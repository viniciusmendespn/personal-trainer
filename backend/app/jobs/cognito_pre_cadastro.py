"""Trigger `PreSignUp` do User Pool — liga o "Entrar com Google" à conta de e-mail.

docs/especificacoes/LOGIN_GOOGLE.md. Sem este trigger, a primeira entrada pelo Google
cria um usuário NOVO no pool (`Google_123…`), com outro `sub` — e o `sub` é o
`user_id` de tudo no produto. Quem já tinha conta com senha entraria numa conta
vazia, sem os próprios dados.

O que ele faz, só no `PreSignUp_ExternalProvider` (qualquer outra origem passa direto):

1. Exige `email_verified` do Google. Sem isso, não liga nada: e-mail não provado não
   pode abrir a conta de ninguém.
2. Procura no pool o usuário NATIVO com aquele e-mail:
   - **CONFIRMED** (ou criado por admin): liga a identidade Google a ele. O `sub`, os
     dados e a SENHA continuam os mesmos — dá para entrar pelos dois caminhos.
   - **UNCONFIRMED**: APAGA e recria. ⚠️ É a defesa contra *pre-account takeover*:
     qualquer um pode criar uma conta não confirmada com o e-mail de outra pessoa e
     uma senha que ele conhece. Confirmar essa conta porque o dono legítimo entrou
     pelo Google entregaria a conta ao invasor. Conta não confirmada nunca recebeu
     token, então não tem dado nenhum para perder.
   - **nenhum**: cria um nativo (e-mail verificado, senha aleatória que ninguém
     conhece) e liga. Assim TODA conta tem usuário nativo: "Esqueceu a senha?"
     funciona para quem quiser passar a entrar com senha, e o admin (ListUsers)
     enxerga todo dono do mesmo jeito.
3. Devolve o evento. O Cognito não cria o usuário `Google_…`: a identidade já está
   ligada ao nativo e os tokens saem com o `sub` dele.

⚠️ Conhecido do Cognito: na PRIMEIRA entrada depois do vínculo, ele pode responder
"Already found an entry for username …" em vez de entrar. O frontend
(`auth/google.ts`) refaz o redirect uma vez — na segunda o vínculo já existe e entra.

⚠️ Este módulo NÃO importa nada de `app` (cold start curto: o Cognito dá 5 s ao
trigger) e o ARN do pool vem do evento — o template não pode referenciar o pool
na policy desta função sem fechar um ciclo (pool → função → pool).

⚠️ O `AdminCreateUser` daqui dispara este MESMO trigger (`PreSignUp_AdminCreateUser`),
que passa direto pela primeira linha do handler.
"""
import logging
import os
import re
import secrets
import string
import time

import boto3
from botocore.config import Config

logger = logging.getLogger()
logger.setLevel(logging.INFO)

# ⚠️ Timeouts curtos: o Cognito mata o trigger em 5 s. O default do botocore
# (60 s de conexão, retries) faria a falha virar um timeout mudo, sem log.
_CONFIG = Config(connect_timeout=2, read_timeout=3, retries={"max_attempts": 2, "mode": "standard"})

# ⚠️ Cliente criado no INIT da Lambda, não na primeira chamada. Medido no ar em
# 25/11/2026: com import e criação dentro do handler, a 256 MB, só isso levava
# ~4,7 s — somado às 4 chamadas ao Cognito, todo login Google estourava os 5 s do
# trigger (`Sandbox.Timedout`) sem escrever nada. O init roda com CPU cheia, e a
# função tem 1024 MB (CPU proporcional à memória), como a API.
# Fora da Lambda (teste offline) o cliente fica para o dublê.
_cognito = boto3.client("cognito-idp", config=_CONFIG) if os.environ.get("AWS_LAMBDA_FUNCTION_NAME") else None

# O e-mail entra num `Filter` do ListUsers, que é uma string com aspas. Só aceita o
# formato comum — o que não casar não liga conta nenhuma.
_EMAIL = re.compile(r"^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$")

# Nome do provedor como o Cognito o espera no AdminLinkProviderForUser. O prefixo
# do `userName` do evento vem em minúsculas ("google_123"), então o mapa é por ele.
_PROVEDORES = {"google": "Google"}


def _cliente():
    global _cognito
    if _cognito is None:
        _cognito = boto3.client("cognito-idp", config=_CONFIG)
    return _cognito


def _chamar(nome: str, **kw):
    """Chamada ao Cognito com o tempo no log — é o único rastro de um trigger lento."""
    cliente = _cliente()  # fora do cronômetro: mede-se só a chamada
    inicio = time.monotonic()
    try:
        return getattr(cliente, nome)(**kw)
    finally:
        logger.info("[google] %s %.0f ms", nome, (time.monotonic() - inicio) * 1000)


def _senha_aleatoria() -> str:
    """Senha que ninguém conhece, dentro da política do pool (maiúscula, minúscula,
    número, 8+). Quem quiser entrar com senha define uma em "Esqueceu a senha?"."""
    base = [
        secrets.choice(string.ascii_uppercase),
        secrets.choice(string.ascii_lowercase),
        secrets.choice(string.digits),
    ]
    resto = [secrets.choice(string.ascii_letters + string.digits) for _ in range(37)]
    senha = base + resto
    secrets.SystemRandom().shuffle(senha)
    return "".join(senha)


def _verificado(valor) -> bool:
    return str(valor).strip().lower() == "true"


def _nativos(pool: str, email: str) -> list[dict]:
    """Usuários do pool com este e-mail que NÃO são identidades externas."""
    resp = _chamar("list_users", UserPoolId=pool, Filter=f'email = "{email}"', Limit=10)
    return [u for u in resp.get("Users", []) if u.get("UserStatus") != "EXTERNAL_PROVIDER"]


def _atributo(usuario: dict, nome: str):
    for a in usuario.get("Attributes", []):
        if a.get("Name") == nome:
            return a.get("Value")
    return None


def _foto(atributos: dict) -> str | None:
    """Foto do perfil Google (`picture`), só https e dentro do limite do Cognito (2048).
    Vai para a conta de e-mail porque, depois do vínculo, o token é o DELA: sem isto o app
    nunca veria a foto. Copiar para o storage do produto é trabalho do backend, não daqui."""
    foto = (atributos.get("picture") or "").strip()
    return foto if foto.startswith("https://") and len(foto) <= 2048 else None


def _criar_nativo(pool: str, email: str, nome: str | None, foto: str | None = None) -> str:
    atributos = [
        {"Name": "email", "Value": email},
        {"Name": "email_verified", "Value": "true"},
    ]
    if nome:
        atributos.append({"Name": "name", "Value": nome[:200]})
    if foto:
        atributos.append({"Name": "picture", "Value": foto})
    resp = _chamar("admin_create_user", 
        UserPoolId=pool,
        Username=email,
        UserAttributes=atributos,
        MessageAction="SUPPRESS",  # nada de e-mail de convite com senha temporária
    )
    username = resp["User"]["Username"]
    # Tira do FORCE_CHANGE_PASSWORD: senão o usuário nasce num estado que pede troca
    # de senha no primeiro login por senha.
    _chamar("admin_set_user_password", 
        UserPoolId=pool, Username=username, Password=_senha_aleatoria(), Permanent=True
    )
    return username


def vincular(event: dict) -> dict:
    pool = event["userPoolId"]
    user_name = event.get("userName") or ""
    prefixo, _, id_externo = user_name.partition("_")
    provedor = _PROVEDORES.get(prefixo.lower())
    if not provedor or not id_externo:
        raise Exception("Provedor de login não suportado.")

    atributos = (event.get("request") or {}).get("userAttributes") or {}
    email = (atributos.get("email") or "").strip().lower()
    if not _EMAIL.match(email):
        raise Exception("Sua conta Google não informou um e-mail válido.")
    if not _verificado(atributos.get("email_verified")):
        raise Exception("O e-mail da sua conta Google não está verificado.")

    nativos = _nativos(pool, email)
    confirmados = [u for u in nativos if u.get("UserStatus") != "UNCONFIRMED"]
    pendentes = [u for u in nativos if u.get("UserStatus") == "UNCONFIRMED"]

    foto = _foto(atributos)
    if confirmados:
        destino = confirmados[0]["Username"]
        mudar = []
        if not _verificado(_atributo(confirmados[0], "email_verified")):
            # O Google acabou de provar o e-mail: o atributo passa a dizer a verdade.
            mudar.append({"Name": "email_verified", "Value": "true"})
        if foto and _atributo(confirmados[0], "picture") != foto:
            mudar.append({"Name": "picture", "Value": foto})
        if mudar:
            _chamar("admin_update_user_attributes", 
                UserPoolId=pool,
                Username=destino,
                UserAttributes=mudar,
            )
        logger.info("[google] vinculando a conta existente %s", destino)
    else:
        for pendente in pendentes:
            # Defesa contra pre-account takeover — ver a docstring do módulo.
            _chamar("admin_delete_user", UserPoolId=pool, Username=pendente["Username"])
            logger.info("[google] conta nao confirmada apagada antes do vinculo: %s", pendente["Username"])
        destino = _criar_nativo(pool, email, atributos.get("name"), foto)
        logger.info("[google] conta nova %s", destino)

    _chamar("admin_link_provider_for_user", 
        UserPoolId=pool,
        DestinationUser={"ProviderName": "Cognito", "ProviderAttributeValue": destino},
        SourceUser={
            "ProviderName": provedor,
            "ProviderAttributeName": "Cognito_Subject",
            "ProviderAttributeValue": id_externo,
        },
    )
    return event


def handler(event, context):
    if event.get("triggerSource") != "PreSignUp_ExternalProvider":
        return event
    return vincular(event)
