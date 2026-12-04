"""Teste do vinculo do "Entrar com Google" -- roda OFFLINE, sem tocar em nada.

Dubla o cliente do Cognito de `app.jobs.cognito_pre_cadastro`. Rodar o trigger de
verdade exigiria um login Google real, e o efeito dele (vincular, criar, APAGAR
conta) e exatamente o tipo de escrita que nao se faz contra o pool de producao num
teste. A logica e pura; o dublê grava cada chamada e o teste confere a ordem.

O que ele prova (docs/especificacoes/LOGIN_GOOGLE.md):
   1. Origem que nao e Google passa direto, sem chamar o Cognito (cadastro por
      senha, AdminCreateUser do proprio trigger).
   2. Conta CONFIRMADA com o mesmo e-mail: vincula a ELA, nao cria nem apaga nada.
      E o que mantem o `sub`, os dados e a senha.
   3. Conta confirmada com email_verified=false ganha o atributo verdadeiro.
   4. Conta NAO CONFIRMADA: e apagada ANTES de criar a nova (pre-account takeover).
   5. Nenhuma conta: cria nativa com e-mail verificado, convite suprimido, senha
      permanente, e vincula a ela.
   6. Identidade externa ja existente com o mesmo e-mail NAO conta como nativa.
   7. Google sem email_verified: recusa, sem nenhuma escrita.
   8. E-mail fora do formato (aspas no filtro do ListUsers): recusa sem consultar.
   9. E-mail com maiusculas e comparado em minusculas.
  10. A senha aleatoria atende a politica do pool.

Uso:
    cd backend
    python -m scripts.teste_login_google
"""
import re

from app.jobs import cognito_pre_cadastro as trigger

POOL = "us-east-1_TESTE"
falhas = 0
total = 0


def conferir(cond: bool, descricao: str) -> None:
    global falhas, total
    total += 1
    if cond:
        print(f"  ok  {descricao}")
    else:
        falhas += 1
        print(f"  FALHOU  {descricao}")


class CognitoDuble:
    def __init__(self, usuarios: list[dict]):
        self.usuarios = usuarios
        self.chamadas: list[tuple[str, dict]] = []

    def list_users(self, **kw):
        self.chamadas.append(("list_users", kw))
        return {"Users": self.usuarios}

    def admin_create_user(self, **kw):
        self.chamadas.append(("admin_create_user", kw))
        return {"User": {"Username": "novo-uuid"}}

    def admin_set_user_password(self, **kw):
        self.chamadas.append(("admin_set_user_password", kw))

    def admin_delete_user(self, **kw):
        self.chamadas.append(("admin_delete_user", kw))

    def admin_update_user_attributes(self, **kw):
        self.chamadas.append(("admin_update_user_attributes", kw))

    def admin_link_provider_for_user(self, **kw):
        self.chamadas.append(("admin_link_provider_for_user", kw))

    def nomes(self) -> list[str]:
        return [n for n, _ in self.chamadas]

    def args(self, nome: str) -> dict:
        return next(kw for n, kw in self.chamadas if n == nome)


def evento(email="ana@gmail.com", verificado="true", fonte="PreSignUp_ExternalProvider", nome="Ana",
           foto=None):
    attrs = {"email": email, "email_verified": verificado, "name": nome}
    if foto is not None:
        attrs["picture"] = foto
    return {
        "triggerSource": fonte,
        "userPoolId": POOL,
        "userName": "google_1122334455",
        "request": {"userAttributes": attrs},
        "response": {},
    }


def usuario(username, status, verificado="true", email="ana@gmail.com"):
    return {
        "Username": username,
        "UserStatus": status,
        "Attributes": [{"Name": "email", "Value": email}, {"Name": "email_verified", "Value": verificado}],
    }


def rodar(usuarios, ev):
    duble = CognitoDuble(usuarios)
    trigger._cognito = duble
    erro = None
    try:
        trigger.handler(ev, None)
    except Exception as e:  # noqa: BLE001 - o teste quer ver a mensagem
        erro = e
    return duble, erro


print("1. origem que nao e Google")
for fonte in ("PreSignUp_SignUp", "PreSignUp_AdminCreateUser"):
    d, e = rodar([], evento(fonte=fonte))
    conferir(e is None and d.chamadas == [], f"{fonte} passa direto, sem chamar o Cognito")

print("2. conta confirmada")
d, e = rodar([usuario("uuid-antigo", "CONFIRMED")], evento())
conferir(e is None, "sem erro")
conferir(d.nomes() == ["list_users", "admin_link_provider_for_user"], "so consulta e vincula")
link = d.args("admin_link_provider_for_user")
conferir(link["DestinationUser"] == {"ProviderName": "Cognito", "ProviderAttributeValue": "uuid-antigo"},
         "destino e a conta existente")
conferir(link["SourceUser"] == {"ProviderName": "Google", "ProviderAttributeName": "Cognito_Subject",
                                "ProviderAttributeValue": "1122334455"},
         "origem e o Google com o id do provedor (prefixo minusculo mapeado para 'Google')")

print("3. conta confirmada sem email_verified")
d, e = rodar([usuario("uuid-antigo", "CONFIRMED", verificado="false")], evento())
conferir(d.nomes() == ["list_users", "admin_update_user_attributes", "admin_link_provider_for_user"],
         "marca o e-mail verificado antes de vincular")

print("4. conta nao confirmada")
d, e = rodar([usuario("uuid-pendente", "UNCONFIRMED")], evento())
conferir(e is None, "sem erro")
conferir(d.nomes() == ["list_users", "admin_delete_user", "admin_create_user",
                       "admin_set_user_password", "admin_link_provider_for_user"],
         "apaga ANTES de criar e vincular")
conferir(d.args("admin_delete_user")["Username"] == "uuid-pendente", "apaga a pendente certa")
conferir(d.args("admin_link_provider_for_user")["DestinationUser"]["ProviderAttributeValue"] == "novo-uuid",
         "vincula a conta NOVA, nunca a pendente")

print("5. nenhuma conta")
d, e = rodar([], evento())
conferir(d.nomes() == ["list_users", "admin_create_user", "admin_set_user_password",
                       "admin_link_provider_for_user"], "cria, fixa senha e vincula")
criar = d.args("admin_create_user")
conferir(criar["MessageAction"] == "SUPPRESS", "convite por e-mail suprimido")
attrs = {a["Name"]: a["Value"] for a in criar["UserAttributes"]}
conferir(attrs == {"email": "ana@gmail.com", "email_verified": "true", "name": "Ana"},
         "e-mail verificado e nome do Google")
conferir(d.args("admin_set_user_password")["Permanent"] is True, "senha permanente (sai do FORCE_CHANGE_PASSWORD)")

print("6. identidade externa nao e conta nativa")
d, e = rodar([usuario("google_999", "EXTERNAL_PROVIDER")], evento())
conferir("admin_create_user" in d.nomes() and "admin_delete_user" not in d.nomes(),
         "ignora o EXTERNAL_PROVIDER e cria a nativa")

print("7. Google sem e-mail verificado")
d, e = rodar([usuario("uuid-antigo", "CONFIRMED")], evento(verificado="false"))
conferir(e is not None and d.chamadas == [], "recusa sem consultar nem escrever")

print("8. e-mail fora do formato")
d, e = rodar([], evento(email='x" or email ^= "'))
conferir(e is not None and d.chamadas == [], "aspas nunca chegam ao Filter")

print("9. maiusculas")
d, e = rodar([usuario("uuid-antigo", "CONFIRMED")], evento(email="Ana@Gmail.COM"))
conferir(d.args("list_users")["Filter"] == 'email = "ana@gmail.com"', "filtro em minusculas")

print("10. senha aleatoria")
for _ in range(50):
    s = trigger._senha_aleatoria()
    if not (len(s) >= 8 and re.search(r"[A-Z]", s) and re.search(r"[a-z]", s) and re.search(r"\d", s)):
        conferir(False, f"senha fora da politica: {s!r}")
        break
else:
    conferir(True, "50 senhas dentro da politica")

FOTO = "https://lh3.googleusercontent.com/a/ACg8ocK=s96-c"

print("11. foto do Google")
d, e = rodar([usuario("uuid-antigo", "CONFIRMED")], evento(foto=FOTO))
conferir(d.nomes() == ["list_users", "admin_update_user_attributes", "admin_link_provider_for_user"],
         "conta existente recebe a foto antes do vinculo")
conferir(d.args("admin_update_user_attributes")["UserAttributes"] == [{"Name": "picture", "Value": FOTO}],
         "so a foto muda")
d, e = rodar([usuario("uuid-antigo", "CONFIRMED", verificado="false")], evento(foto=FOTO))
conferir(len(d.args("admin_update_user_attributes")["UserAttributes"]) == 2,
         "e-mail verificado e foto numa chamada so")
d, e = rodar([], evento(foto=FOTO))
attrs = {a["Name"]: a["Value"] for a in d.args("admin_create_user")["UserAttributes"]}
conferir(attrs.get("picture") == FOTO, "conta nova nasce com a foto")
d, e = rodar([], evento(foto="http://inseguro/x.png"))
attrs = {a["Name"]: a["Value"] for a in d.args("admin_create_user")["UserAttributes"]}
conferir("picture" not in attrs, "foto sem https e ignorada")

print(f"\n{total - falhas}/{total} asserts")
raise SystemExit(1 if falhas else 0)
