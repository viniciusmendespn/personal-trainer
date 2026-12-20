"""Anamnese / ficha de saúde — template configurável pelo personal.

O aluno responde a ficha dentro do app (GET/PUT /v1/aluno/ficha, ficha_service), depois de
virar aluno pela captação. O antigo auto-cadastro público (/cadastro?token=) não emite mais
links (2026-12-04); os endpoints públicos abaixo só atendem tokens já distribuídos, que
expiram em 30 dias — remover a partir de 2027-01-04."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app import aluno_auth
from app.dependencies import get_current_personal_id
from app.models.anamnese import AnamneseResposta, AnamneseTemplate
from app.models.aluno import AlunoCreate
from app.repositories import dynamo_repo as repo
from app.repositories import keys
from app.services import anamnese_padrao, authz, ficha_service, media_service
from app.utils import epoch_ms, new_id, now_iso

router = APIRouter(tags=["anamnese"])


# ── Portal: configuração do template ─────────────────────────────────────────

@router.get("/v1/anamnese/template")
def get_template(personal_id: str = Depends(get_current_personal_id)):
    return anamnese_padrao.carregar_template(personal_id)


@router.get("/v1/anamnese/template/padrao")
def get_template_padrao(personal_id: str = Depends(get_current_personal_id)):
    """Modelo pronto do CoachPilot — para o editor oferecer "restaurar modelo padrão"."""
    return anamnese_padrao.template_padrao()


@router.put("/v1/anamnese/template")
def save_template(body: AnamneseTemplate, personal_id: str = Depends(get_current_personal_id)):
    data = {**body.model_dump(), "salvo_em": now_iso()}
    repo.put_item(keys.pk_personal(personal_id), keys.SK_ANAMNESE_TEMPLATE, data)
    return data


# ── Portal: ver/editar anamnese de um aluno ───────────────────────────────────

@router.get("/v1/alunos/{aluno_id}/anamnese")
def get_anamnese_aluno(aluno_id: str, personal_id: str = Depends(get_current_personal_id)):
    authz.authorize_aluno(personal_id, aluno_id)
    item = repo.clean(repo.get_item(keys.pk_aluno(aluno_id), keys.SK_ANAMNESE_ALUNO)) or {}
    perfil = repo.get_item(keys.pk_aluno(aluno_id), keys.SK_PROFILE) or {}
    # O portal mostra "pedido enviado em…" e se ainda está pendente para o aluno.
    item["ficha_solicitada_em"] = perfil.get("ficha_solicitada_em")
    return item


@router.post("/v1/alunos/{aluno_id}/ficha/solicitar")
def solicitar_ficha(aluno_id: str, personal_id: str = Depends(get_current_personal_id)):
    """Pede a ficha de saúde ao aluno: ela passa a aparecer no app dele (sob demanda)."""
    authz.authorize_aluno(personal_id, aluno_id)
    return ficha_service.solicitar(aluno_id, personal_id)


@router.put("/v1/alunos/{aluno_id}/anamnese")
def update_anamnese_aluno(aluno_id: str, body: AnamneseResposta,
                          personal_id: str = Depends(get_current_personal_id)):
    authz.authorize_aluno(personal_id, aluno_id)
    data = {**body.model_dump(), "preenchido_por": "PERSONAL", "atualizado_em": now_iso()}
    repo.put_item(keys.pk_aluno(aluno_id), keys.SK_ANAMNESE_ALUNO, data)
    return data


# ── Público: auto-cadastro do aluno (LEGADO — só tokens já emitidos) ─────────

class CadastroBody(BaseModel):
    nome: str
    telefone: str
    email: str | None = None
    data_nascimento: str | None = None
    objetivos: list[str] = []
    respostas: dict = {}


@router.get("/v1/public/anamnese")
def get_form_publico(token: str):
    """Retorna o template + info básica do personal para renderizar o form de cadastro."""
    try:
        payload = aluno_auth.verify_cadastro_token(token)
    except ValueError as e:
        raise HTTPException(422, f"Link inválido ou expirado: {e}")
    personal_id = payload["personal_id"]
    template = anamnese_padrao.carregar_template(personal_id)
    perfil = repo.get_item(keys.pk_personal(personal_id), keys.SK_PROFILE) or {}
    nome_personal = perfil.get("nome", "Personal")
    foto_key = perfil.get("foto_s3_key")
    foto_url = media_service.gerar_presigned_view_url(foto_key) if foto_key else None
    return {"template": template, "personal_nome": nome_personal, "personal_foto_url": foto_url}


@router.post("/v1/public/anamnese", status_code=201)
def cadastrar_aluno(body: CadastroBody, token: str):
    """Cria o aluno e salva a anamnese. Retorna magic link do app do aluno."""
    try:
        payload = aluno_auth.verify_cadastro_token(token)
    except ValueError as e:
        raise HTTPException(422, f"Link inválido ou expirado: {e}")
    personal_id = payload["personal_id"]
    # Normaliza telefone (remove +, espaços, traços)
    telefone = body.telefone.replace("+", "").replace(" ", "").replace("-", "").replace("(", "").replace(")", "")
    # Verifica se já existe aluno com esse telefone
    phone_key = keys.pk_phone(personal_id, telefone)
    existing = repo.get_item(phone_key, "PHONE")
    if existing:
        aluno_id = existing["aluno_id"]
    else:
        # Cria o aluno
        from app.services import media_service as ms
        aluno_id = new_id()
        now = now_iso()
        aluno_data = {
            "aluno_id": aluno_id, "personal_id": personal_id,
            "nome": body.nome, "telefone": telefone,
            "email": body.email, "data_nascimento": body.data_nascimento,
            "objetivos": body.objetivos,
            "status": "ATIVO", "agente_habilitado": False,
            "created_at": now, "updated_at": now, "custom": {},
        }
        repo.put_item(keys.pk_aluno(aluno_id), keys.SK_PROFILE, aluno_data)
        repo.put_item(keys.pk_personal(personal_id), keys.sk_aluno_pointer(aluno_id), {
            "aluno_id": aluno_id, "nome": body.nome,
            "status": "ATIVO", "telefone": telefone, "updated_at": now,
        })
        repo.put_item(phone_key, "PHONE", {"aluno_id": aluno_id, "nome": body.nome})
        repo.add_and_set(keys.pk_personal(personal_id), keys.SK_STATS_ALUNOS,
                         add={"total": 1, "ativos": 1}, set_={})
        for obj in body.objetivos:
            repo.add_and_set(keys.pk_personal(personal_id), keys.SK_STATS_OBJETIVOS,
                             add={keys.normalize_objetivo(obj): 1})
    # Salva anamnese
    if body.respostas:
        anamnese_data = {
            "respostas": body.respostas,
            "preenchido_em": now_iso(),
            "preenchido_por": "ALUNO",
        }
        repo.put_item(keys.pk_aluno(aluno_id), keys.SK_ANAMNESE_ALUNO, anamnese_data)
        # Marca no pointer do aluno que tem anamnese
        repo.update_item_if_exists(keys.pk_personal(personal_id), keys.sk_aluno_pointer(aluno_id),
                                   {"tem_anamnese": True})
    existing_profile = repo.get_item(keys.pk_aluno(aluno_id), keys.SK_PROFILE)
    acesso_token = (existing_profile or {}).get("acesso_token")
    if not acesso_token:
        acesso_token = aluno_auth.issue_token(aluno_id, personal_id)
        repo.update_item(keys.pk_aluno(aluno_id), keys.SK_PROFILE, {"acesso_token": acesso_token})
    aluno_auth.consume_cadastro_token(token)
    return {"magic_link": aluno_auth.token_link(acesso_token), "aluno_id": aluno_id}
