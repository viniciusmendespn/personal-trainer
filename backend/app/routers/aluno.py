"""App do aluno (ESPEC §1.5) — escopo limitado à própria partição, via sessão DynamoDB +
cookie HttpOnly. Rota /v1/aluno/* com Authorizer NONE; o cookie é validado na Lambda."""
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, model_validator

from app import aluno_auth
from app.dependencies import get_current_aluno
from app.models.enums import Ator, CanalOrigem, Classificacao
from app.models.ferias import FeriasCreate
from app.models.registro import SerieExec
from app.models.sessao import FinishBody
from app.repositories import dynamo_repo as repo
from app.repositories import keys
from app.models.postagem import MidiaRef, PostagemCreate, PostagemTipo
from app.services import agent_service, alerta_service, anotif_service, badge_service, conhecimento_service, correcao_service, feed_global_service, ferias_service, ficha_service, financeiro_service, locale_service, media_service, meta_service, notif_service, pontos_service, postagem_service, retrospectiva_service, sessao_service
from app.utils import init_series_prescritas, new_id, now_iso, treinos_validos, tz_valido

router = APIRouter(prefix="/v1/aluno", tags=["app-aluno"])

_COOKIE_NAME = "__Host-cp_aluno_session"
# __Host- prefix: Secure + Path=/ obrigatórios; Domain proibido (não passar domain= aqui)
_COOKIE_OPTS: dict = dict(httponly=True, secure=True, samesite="lax", path="/", max_age=15552000)
_ALUNO_ORIGIN = "app.coachpilot.com.br"


class RedeemBody(BaseModel):
    code: str | None = None
    token: str | None = None
    timezone: str | None = None   # IANA detectado no aparelho; só semeia o perfil vazio


def _semear_timezone(aluno_id: str, tz: str | None) -> None:
    """Grava o fuso detectado no aparelho na PRIMEIRA vez, e só.

    Sticky de propósito: se redetectasse a cada acesso, uma viagem de duas semanas reescreveria
    em silêncio o fuso do aluno — e com ele o balde onde caem streak e frequência
    (docs/TIMEZONE.md §5). Depois de semeado, só muda por edição explícita."""
    if not tz or not tz_valido(tz):
        return
    perfil = repo.get_item(keys.pk_aluno(aluno_id), keys.SK_PROFILE) or {}
    if perfil.get("timezone"):
        return
    repo.update_item_if_exists(keys.pk_aluno(aluno_id), keys.SK_PROFILE, {"timezone": tz})


def _require_aluno_origin(request: Request) -> None:
    origin = request.headers.get("origin") or request.headers.get("referer", "")
    if _ALUNO_ORIGIN not in origin:
        raise HTTPException(403, "Origem não permitida")


@router.post("/auth/redeem", status_code=204)
def auth_redeem(body: RedeemBody, request: Request, response: Response):
    _require_aluno_origin(request)
    result = None
    if body.token:
        result = aluno_auth.redeem_token(body.token)
    elif body.code:
        result = aluno_auth.redeem_code(body.code)
    if not result:
        raise HTTPException(400, "Link inválido ou revogado")
    _semear_timezone(result["aluno_id"], body.timezone)
    response.set_cookie(_COOKIE_NAME, result["session_id"], **_COOKIE_OPTS)


@router.get("/auth/me")
def auth_me(request: Request):
    session_id = request.cookies.get(_COOKIE_NAME)
    if not session_id:
        raise HTTPException(401, "Sem sessão")
    sess = aluno_auth.get_session(session_id)
    if not sess:
        raise HTTPException(401, "Sessão expirada")
    aluno = repo.get_item(keys.pk_aluno(sess["aluno_id"]), keys.SK_PROFILE)
    return {**sess, "nome": aluno.get("nome") if aluno else None}


@router.post("/auth/logout", status_code=204)
def auth_logout(request: Request, response: Response):
    session_id = request.cookies.get(_COOKIE_NAME)
    if session_id:
        aluno_auth.delete_session(session_id)
    response.delete_cookie(_COOKIE_NAME, path="/", secure=True)


class AlunoProprioPerfil(BaseModel):
    nome: Optional[str] = None
    descricao: Optional[str] = None
    foto_s3_key: Optional[str] = None


class AvatarUploadUrlBody(BaseModel):
    filename: str
    content_type: str


class StartBody(BaseModel):
    treino_id: str


class RegistroBody(BaseModel):
    series: list[SerieExec]
    exercicio_id: str | None = None
    substituto_nome: str | None = None
    pse: float | None = None   # percepção subjetiva de esforço (0-10); None = "não sei dizer"


@router.get("/me")
def me(ctx: dict = Depends(get_current_aluno)):
    item = repo.get_item(keys.pk_aluno(ctx["aluno_id"]), keys.SK_PROFILE)
    if not item:
        return {}
    profile = repo.clean(item)
    s3_key = profile.get("foto_s3_key")
    if s3_key:
        profile["foto_url"] = media_service.gerar_presigned_view_url(s3_key)
    return profile


@router.put("/me")
def update_me(body: AlunoProprioPerfil, ctx: dict = Depends(get_current_aluno)):
    fields = body.model_dump(exclude_none=True)
    if not fields:
        raise HTTPException(400, "Nenhum campo informado")
    fields["updated_at"] = now_iso()
    updated = repo.update_item(keys.pk_aluno(ctx["aluno_id"]), keys.SK_PROFILE, fields, return_values=True)
    # Sync foto_s3_key no pointer do personal para atualizar a lista de alunos
    if "foto_s3_key" in fields or "nome" in fields:
        pointer = repo.get_item(keys.pk_personal(ctx["personal_id"]), keys.sk_aluno_pointer(ctx["aluno_id"]))
        if pointer:
            pointer_fields: dict = {}
            if "nome" in fields:
                pointer_fields["nome"] = fields["nome"]
            if "foto_s3_key" in fields:
                pointer_fields["foto_s3_key"] = fields["foto_s3_key"]
            if pointer_fields:
                repo.update_item(keys.pk_personal(ctx["personal_id"]),
                                 keys.sk_aluno_pointer(ctx["aluno_id"]), pointer_fields)
    result = repo.clean(updated)
    s3_key = result.get("foto_s3_key")
    if s3_key:
        result["foto_url"] = media_service.gerar_presigned_view_url(s3_key)
    return result


@router.post("/me/avatar/upload-url")
def me_avatar_upload_url(body: AvatarUploadUrlBody, ctx: dict = Depends(get_current_aluno)):
    result = media_service.gerar_presigned_upload_url_perfil(
        "aluno", ctx["aluno_id"], body.filename, body.content_type
    )
    if not result:
        raise HTTPException(502, "Não foi possível gerar a URL de upload.")
    return result


class FichaBody(BaseModel):
    respostas: dict = {}
    email: Optional[str] = None
    data_nascimento: Optional[str] = None


@router.get("/ficha")
def get_ficha(ctx: dict = Depends(get_current_aluno)):
    """Ficha de saúde (anamnese) — estado + perguntas. Ver ficha_service."""
    return ficha_service.estado(ctx["aluno_id"], ctx["personal_id"])


@router.put("/ficha")
def responder_ficha(body: FichaBody, ctx: dict = Depends(get_current_aluno)):
    return ficha_service.responder(ctx["aluno_id"], ctx["personal_id"], body.respostas,
                                   email=body.email, data_nascimento=body.data_nascimento)


@router.get("/personal")
def get_personal_profile(ctx: dict = Depends(get_current_aluno)):
    """Retorna o perfil público do personal — para a aba 'Sobre o Personal' no app do aluno."""
    item = repo.get_item(keys.pk_personal(ctx["personal_id"]), keys.SK_PROFILE)
    if not item:
        return {"personal_id": ctx["personal_id"]}
    profile = repo.clean(item)
    s3_key = profile.get("foto_s3_key")
    if s3_key:
        profile["foto_url"] = media_service.gerar_presigned_view_url(s3_key)
    return profile


@router.get("/conhecimento")
def conhecimento_listar(ctx: dict = Depends(get_current_aluno)):
    """Nomes dos arquivos da base de conhecimento do personal — só pra exibir antes de baixar."""
    return [{"filename": a["filename"]} for a in conhecimento_service.list_arquivos(ctx["personal_id"])]


@router.get("/conhecimento/download")
def conhecimento_download(ctx: dict = Depends(get_current_aluno)):
    try:
        url = conhecimento_service.gerar_zip_download_url(ctx["personal_id"])
    except ValueError as e:
        raise HTTPException(413, str(e))
    if not url:
        raise HTTPException(404, "Seu personal ainda não disponibilizou material.")
    return {"download_url": url}


@router.get("/hoje")
def hoje(ctx: dict = Depends(get_current_aluno)):
    aluno_id = ctx["aluno_id"]
    treinos = treinos_validos(repo.query_pk(keys.pk_aluno(aluno_id),
                                            sk_prefix=keys.SK_TREINO_PREFIX))
    hoje_str = locale_service.hoje(locale_service.tz_do_aluno(aluno_id, ctx["personal_id"]))
    treinos = [
        t for t in treinos
        if t.get("ativo", True)
        and (not t.get("data_inicio") or t["data_inicio"] <= hoje_str)
        and (not t.get("data_fim") or t["data_fim"] >= hoje_str)
    ]
    treinos.sort(key=lambda t: t.get("ordem", 0))
    ult_prox = sessao_service.ultimo_e_proximo(aluno_id)
    return {
        "hoje": agent_service.treino_de_hoje(aluno_id)["treinos"],
        "treinos": repo.clean_all(treinos),
        "ultimo": ult_prox["ultimo"],
        "proximo": ult_prox["proximo"],
    }


@router.get("/treinos/{treino_id}/exercicios")
def exercicios(treino_id: str, ctx: dict = Depends(get_current_aluno)):
    items = repo.query_pk(keys.pk_aluno(ctx["aluno_id"]), sk_prefix=keys.sk_exercicio_prefix(treino_id))
    items.sort(key=lambda e: e.get("ordem", 0))
    cleaned = repo.clean_all(items)
    _enrich_exercicios_substitutos(cleaned, ctx["personal_id"])
    return cleaned


@router.get("/sessao")
def get_sessao(ctx: dict = Depends(get_current_aluno)):
    return repo.clean(sessao_service.get_active(ctx["aluno_id"]))


def _lib_by_nome(personal_id: str) -> dict[str, dict]:
    """Biblioteca do personal indexada por nome (lowercase) — usada pra casar exercícios
    prescritos com seus defaults da biblioteca (links úteis, substitutos)."""
    lib = repo.query_pk(keys.pk_personal(personal_id), sk_prefix=keys.EXLIB_PREFIX)
    return {item["nome"].strip().lower(): item for item in lib if item.get("nome")}


def _enrich_sessao_recursos(sessao: dict, personal_id: str, lib_by_nome: dict[str, dict] | None = None) -> None:
    """Adiciona campo `recursos` em cada exercício.
    Fórmula: (biblioteca_ao_vivo - links_uteis_excluidos) | links_uteis (adições diretas).
    """
    exs = sessao.get("exercicios") or []
    if not exs:
        return
    lib_by_nome = lib_by_nome if lib_by_nome is not None else _lib_by_nome(personal_id)
    nome_to_links: dict[str, list[str]] = {
        nome: item.get("links_uteis") or [] for nome, item in lib_by_nome.items() if item.get("links_uteis")
    }
    all_sks: set[str] = set()
    for ex in exs:
        for sk in nome_to_links.get((ex.get("nome") or "").strip().lower(), []):
            all_sks.add(sk)
        for sk in (ex.get("links_uteis") or []):
            all_sks.add(sk)
    if not all_sks:
        return
    pk_pt = keys.pk_personal(personal_id)
    posts_by_sk: dict[str, dict] = {}
    for sk in all_sks:
        raw = repo.get_item(pk_pt, sk)
        if raw:
            p = repo.clean(raw)
            for m in p.get("midias") or []:
                if m.get("s3_key") and not m.get("url"):
                    m["url"] = media_service.gerar_presigned_view_url(m["s3_key"])
            p["post_sk"] = sk
            posts_by_sk[sk] = p
    for ex in exs:
        nome_lower = (ex.get("nome") or "").strip().lower()
        lib_sks = set(nome_to_links.get(nome_lower, []))
        excluded = set(ex.get("links_uteis_excluidos") or [])
        additions = set(ex.get("links_uteis") or [])
        effective = (lib_sks - excluded) | additions
        ex["recursos"] = [posts_by_sk[sk] for sk in effective if sk in posts_by_sk]


def _with_series_fallback(sub: dict, fallback: list[dict]) -> dict:
    if sub.get("series_prescritas"):
        return sub
    return {**sub, "series_prescritas": fallback}


def _enrich_exercicios_substitutos(exs: list[dict], personal_id: str, lib_by_nome: dict[str, dict] | None = None) -> None:
    """Adiciona campo `substitutos_efetivos` em cada exercício.
    Fórmula: (substitutos da biblioteca - substitutos_excluidos) + substitutos (adições diretas),
    dedupe por nome (lowercase) dando prioridade ao item do treino. Sem I/O extra — os
    substitutos já são valores embutidos (snapshot), não referências a resolver.
    Substitutos sem prescrição própria herdam a prescrição do próprio exercício (fallback),
    pra o aluno sempre ver um bloco de séries concreto.
    """
    if not exs:
        return
    lib_by_nome = lib_by_nome if lib_by_nome is not None else _lib_by_nome(personal_id)
    for ex in exs:
        nome_lower = (ex.get("nome") or "").strip().lower()
        lib_item = lib_by_nome.get(nome_lower)
        lib_subs = (lib_item or {}).get("substitutos") or []
        excluded = {n.strip().lower() for n in (ex.get("substitutos_excluidos") or [])}
        treino_subs = ex.get("substitutos") or []
        treino_nomes = {(s.get("nome") or "").strip().lower() for s in treino_subs}
        herdados = [s for s in lib_subs if (s.get("nome") or "").strip().lower() not in excluded
                    and (s.get("nome") or "").strip().lower() not in treino_nomes]
        fallback = init_series_prescritas(
            ex.get("series_prescritas"), ex.get("series"), ex.get("reps_prescritas"), ex.get("carga_prescrita")
        )
        ex["substitutos_efetivos"] = [_with_series_fallback(s, fallback) for s in (herdados + treino_subs)]


@router.get("/sessao/exercicios")
def sessao_exercicios(ctx: dict = Depends(get_current_aluno)):
    """Sessão ativa com todos os exercícios + o que já foi registrado (ver treino todo)."""
    result = sessao_service.sessao_exercicios(ctx["aluno_id"])
    if result:
        lib_by_nome = _lib_by_nome(ctx["personal_id"])
        _enrich_sessao_recursos(result, ctx["personal_id"], lib_by_nome)
        _enrich_exercicios_substitutos(result.get("exercicios") or [], ctx["personal_id"], lib_by_nome)
    return result


@router.post("/sessao/start", status_code=201)
def start(body: StartBody, ctx: dict = Depends(get_current_aluno)):
    return repo.clean(sessao_service.start_session(ctx["personal_id"], ctx["aluno_id"], body.treino_id, iniciado_pelo_aluno=True))


@router.post("/sessao/advance")
def advance(ctx: dict = Depends(get_current_aluno)):
    return repo.clean(sessao_service.advance(ctx["aluno_id"]))


@router.post("/sessao/cancel", status_code=204)
def cancel(ctx: dict = Depends(get_current_aluno)):
    sessao_service.cancelar(ctx["aluno_id"])


@router.post("/sessao/finish")
def finish(body: FinishBody | None = None, ctx: dict = Depends(get_current_aluno)):
    return repo.clean(sessao_service.finish(ctx["aluno_id"], body))


@router.post("/registros", status_code=201)
def registrar(body: RegistroBody, ctx: dict = Depends(get_current_aluno)):
    """Substitui as séries do exercício (permite registrar e editar depois)."""
    series = [s.model_dump() for s in body.series]
    registro, pr = sessao_service.set_series(
        ctx["aluno_id"], body.exercicio_id, series,
        canal=CanalOrigem.PORTAL, classificacao=Classificacao.AUTO, ator=Ator.ALUNO,
        substituto_nome=body.substituto_nome, pse=body.pse)
    out = repo.clean(registro)
    # Streak atual para aplicar multiplicador (1 GetItem, compartilhado entre os awards)
    st = repo.get_item(keys.pk_aluno(ctx["aluno_id"]), keys.SK_STATS_ALUNO) or {}
    streak = int(st.get("streak_atual", 0))
    if pr:
        out["pr_novo"] = pr
        pontos_service.award(ctx["aluno_id"], "PR", ctx["personal_id"],
                             descricao=f"Novo recorde: {pr}", streak=streak)
        meta_service.verificar_metas_carga(
            ctx["aluno_id"], ctx["personal_id"], body.exercicio_id or "", float(pr),
            chave=sessao_service.chave_exercicio(out.get("exercicio_nome")),
        )
    # Só séries válidas pontuam — aquecimento e anotações de metcon (flags materializadas
    # em set_series) não contam
    if any(not s.get("aquecimento") and not s.get("contexto") for s in series):
        pontos_service.award(ctx["aluno_id"], "SERIE", ctx["personal_id"],
                            descricao="Série registrada", streak=streak)
    return out


@router.get("/exercicios")
def list_exercicios(historico: int = 0, ctx: dict = Depends(get_current_aluno)):
    """Sem flag: programa atual (shape original). Com historico=1: todos os exercícios já
    feitos (catálogo EXCAT# + programa atual), por chave canônica, em ordem alfabética."""
    return sessao_service.list_exercicios_aluno(ctx["aluno_id"], incluir_historico=bool(historico))


@router.get("/exercicios/evolucao")
def evolucao_por_chave(chave: str, ctx: dict = Depends(get_current_aluno)):
    """Evolução pelo nome canônico — funciona para exercício fora do programa atual."""
    if not chave.strip():
        raise HTTPException(400, "Informe a chave do exercício.")
    return sessao_service.evolucao_por_chave(ctx["aluno_id"], chave.strip())


@router.get("/exercicios/feed")
def feed_por_chave(chave: str, limit: int = 50, cursor: str | None = None,
                   ctx: dict = Depends(get_current_aluno)):
    """Feed unificado pelo nome canônico (1 Query GSI1, paginado, mais recente primeiro)."""
    if not chave.strip():
        raise HTTPException(400, "Informe a chave do exercício.")
    items, next_cursor = correcao_service.feed_por_chave(ctx["aluno_id"], chave.strip(), limit, cursor)
    return {"items": items, "next_cursor": next_cursor}


@router.get("/exercicios/{exercicio_id}/evolucao")
def evolucao(exercicio_id: str, ctx: dict = Depends(get_current_aluno)):
    return sessao_service.evolucao_exercicio(ctx["aluno_id"], exercicio_id)


@router.get("/exercicios/historico")
def historico_exercicio_aluno(exercicio_nome: str, limit: int = 1, ctx: dict = Depends(get_current_aluno)):
    """Último(s) registro(s) de um exercício — 1 GSI read. Nome passado pelo cliente (já presente no ExSessao)."""
    chave = sessao_service.chave_exercicio(exercicio_nome)
    return repo.clean_all(repo.query_gsi1_last(keys.gsi1_registro(ctx["aluno_id"], chave), limit))


class PrEditBody(BaseModel):
    chave: str
    carga: float | str   # aceita "62,5" digitado em pt-BR, como SerieExec.carga


@router.get("/exercicios/pr")
def pr_exercicio_aluno(exercicio_nome: str | None = None, chave: str | None = None,
                       ctx: dict = Depends(get_current_aluno)):
    """PR (recorde) de um exercício — 1 GetItem. Fonte: STATS#PR#{chave}.
    `chave` tem precedência; `exercicio_nome` segue por compat (e não alcança PR de WOD,
    cuja chave é `wod#…` e não sai de `chave_exercicio(nome)`)."""
    return sessao_service.get_pr(ctx["aluno_id"], chave or exercicio_nome or "")


@router.put("/exercicios/pr")
def editar_pr_aluno(body: PrEditBody, ctx: dict = Depends(get_current_aluno)):
    """Corrige o valor do recorde. Não conta como recorde novo: sem ponto, meta ou badge."""
    return sessao_service.editar_pr(ctx["aluno_id"], body.chave, body.carga, Ator.ALUNO.value)


@router.delete("/exercicios/pr", status_code=204)
def excluir_pr_aluno(chave: str, ctx: dict = Depends(get_current_aluno)):
    """Apaga o recorde do exercício."""
    sessao_service.excluir_pr(ctx["aluno_id"], chave)


@router.get("/exercicios/{exercicio_id}/midia")
def midia_exercicio_aluno(exercicio_id: str, ctx: dict = Depends(get_current_aluno)):
    """Vídeos/fotos (execução do aluno + correção do personal) anexados nesse exercício."""
    return media_service.list_midia_exercicio(ctx["aluno_id"], exercicio_id)


@router.get("/sessoes")
def list_sessoes(limit: int = 10, cursor: str | None = None, ctx: dict = Depends(get_current_aluno)):
    """Histórico de sessões finalizadas (mais recentes primeiro) — timeline do aluno."""
    items, next_cursor = sessao_service.list_sessoes(ctx["aluno_id"], limit, cursor)
    return {"items": items, "next_cursor": next_cursor}


@router.get("/sessoes/{sessao_id}")
def get_sessao_detalhe_aluno(sessao_id: str, ctx: dict = Depends(get_current_aluno)):
    """Detalhe completo de uma sessão com prescrição + mídia por exercício."""
    aluno_id = ctx["aluno_id"]
    pk = keys.pk_aluno(aluno_id)
    idx = repo.get_item(pk, keys.sk_sessao_idx(sessao_id))
    if not idx:
        raise HTTPException(404, "Sessão não encontrada")
    session = repo.get_item(pk, idx["sk"])
    if not session:
        raise HTTPException(404, "Sessão não encontrada")
    s = repo.clean(session)
    sessao_service.ordenar_exec_por_prescricao(s)
    snap_by_id = {e["exercicio_id"]: e for e in s.get("exercicios", [])}
    for ex in s.get("exercicios_exec") or []:
        snap = snap_by_id.get(ex.get("exercicio_id", ""), {})
        if ex.get("tipo_exercicio") == "PERFORMANCE" and ex.get("unidade_reps") is None:
            ex["unidade_reps"] = snap.get("unidade_reps")
        ex["midia"] = media_service.list_midia_exercicio(aluno_id, ex["exercicio_id"])
        ex["relatos"] = correcao_service.relatos_sessao(aluno_id, ex["exercicio_id"], sessao_id)
    return s


@router.get("/resumo")
def resumo(ctx: dict = Depends(get_current_aluno)):
    return sessao_service.resumo_aluno(ctx["aluno_id"])


@router.get("/avaliacoes")
def avaliacoes(ctx: dict = Depends(get_current_aluno)):
    items = repo.query_pk(keys.pk_aluno(ctx["aluno_id"]), sk_prefix=keys.AVAL_PREFIX)
    return repo.clean_all(items)


class ChatBody(BaseModel):
    text: str


class MidiaUploadUrlBody(BaseModel):
    filename: str
    content_type: str


class MidiaRegistrarBody(BaseModel):
    s3_key: str
    tipo: str                          # "video_execucao" | "foto_exercicio"
    exercicio_id: str
    exercicio_nome: str | None = None


@router.post("/midia/upload-url")
def midia_upload_url(body: MidiaUploadUrlBody, ctx: dict = Depends(get_current_aluno)):
    result = media_service.gerar_presigned_upload_url(ctx["aluno_id"], body.filename, body.content_type)
    if not result:
        raise HTTPException(502, "Não foi possível gerar a URL de upload.")
    return result


@router.post("/midia", status_code=201)
def midia_registrar(body: MidiaRegistrarBody, ctx: dict = Depends(get_current_aluno)):
    item = media_service.registrar_midia_vinculada(
        ctx["aluno_id"], body.exercicio_id, body.exercicio_nome, body.tipo, body.s3_key
    )
    notif_service.criar(
        ctx["personal_id"], "MIDIA", "Nova mídia de execução",
        f"O aluno enviou uma mídia em {body.exercicio_nome or 'um exercício'} pra você analisar.",
        aluno_id=ctx["aluno_id"],
        ref_extra={"exercicio_id": body.exercicio_id, "exercicio_nome": body.exercicio_nome,
                   "chave": sessao_service.chave_exercicio(body.exercicio_nome or "")},
    )
    return {"ok": 1, "midia_id": item["midia_id"]}


class CheckinBody(BaseModel):
    s3_key: str


@router.post("/sessao/{sessao_id}/checkin")
def sessao_checkin(sessao_id: str, body: CheckinBody, ctx: dict = Depends(get_current_aluno)):
    """Vincula a foto de check-in tirada ao fim do treino à sessão (foto já enviada via presigned URL)."""
    return sessao_service.set_checkin(ctx["aluno_id"], sessao_id, body.s3_key)


@router.get("/historico/mes")
def historico_mes(ano: int, mes: int, ctx: dict = Depends(get_current_aluno)):
    """Resumo do mês p/ o calendário do histórico: dias treinados, destaques e fotos de check-in."""
    return sessao_service.historico_mes(ctx["aluno_id"], ano, mes)


@router.get("/historico/intervalo")
def historico_intervalo(de: str, ate: str, ctx: dict = Depends(get_current_aluno)):
    """Sessões que começaram em [de, ate) — o cliente manda os dois instantes UTC que
    delimitam o dia no fuso dele. Usado pelo feed p/ abrir o treino do dia de um post."""
    return {"sessoes": sessao_service.sessoes_no_intervalo(ctx["aluno_id"], de, ate)}


class RelatoBody(BaseModel):
    tipo: str                          # "dor" | "duvida"
    exercicio_id: str | None = None
    exercicio_nome: str | None = None
    descricao: str


@router.post("/relato", status_code=201)
def relato(body: RelatoBody, ctx: dict = Depends(get_current_aluno)):
    """Relato de dor ou dúvida sobre um exercício — cria item próprio + notificação ao personal."""
    sessao_ativa = sessao_service.get_active(ctx["aluno_id"])
    sessao_id = sessao_ativa["sessao_id"] if sessao_ativa else None
    if body.tipo == "dor":
        alerta_service.registrar_dor(
            ctx["personal_id"], ctx["aluno_id"], body.descricao,
            exercicio_id=body.exercicio_id, exercicio_nome=body.exercicio_nome,
            canal=CanalOrigem.PORTAL, ator=Ator.ALUNO, sessao_id=sessao_id,
        )
    else:
        alerta_service.registrar_duvida(
            ctx["personal_id"], ctx["aluno_id"], body.descricao,
            exercicio_id=body.exercicio_id, exercicio_nome=body.exercicio_nome,
            canal=CanalOrigem.PORTAL, ator=Ator.ALUNO, sessao_id=sessao_id,
        )
    return {"ok": 1}


class ComentarRelatoBody(BaseModel):
    relato_sk: str
    texto: str | None = None
    midias: list[MidiaRef] = []

    @model_validator(mode="after")
    def ao_menos_texto_ou_midia(self):
        if not self.texto and not self.midias:
            raise ValueError("Informe um texto ou ao menos uma mídia.")
        return self


@router.post("/relato/comentar", status_code=201)
def comentar_relato(body: ComentarRelatoBody, ctx: dict = Depends(get_current_aluno)):
    """Aluno adiciona comentário (com ou sem mídia) em uma thread de dor ou dúvida."""
    midias = [m.model_dump() for m in body.midias]
    item = alerta_service.adicionar_comentario(ctx["aluno_id"], body.relato_sk, Ator.ALUNO.value, body.texto, midias)
    if not item:
        raise HTTPException(404, "Relato não encontrado")
    tipo_notif = "DOR" if body.relato_sk.startswith("DOR#") else "DUVIDA"
    preview = body.texto or "Enviou uma mídia"
    notif_service.criar(
        ctx["personal_id"], tipo_notif, "Novo comentário do aluno",
        preview[:120] + ("…" if len(preview) > 120 else ""),
        aluno_id=ctx["aluno_id"],
        ref_extra={"relato_sk": body.relato_sk, "relato_tipo": tipo_notif.lower(),
                   "exercicio_id": item.get("exercicio_id"), "chave": item.get("chave"),
                   "exercicio_nome": item.get("exercicio_nome")},
    )
    return {"ok": 1}


@router.get("/notificacoes")
def list_anotif(limit: int = 30, cursor: str | None = None,
                ctx: dict = Depends(get_current_aluno)):
    items, next_cursor = anotif_service.listar(ctx["aluno_id"], limit, cursor)
    return {"items": items, "next_cursor": next_cursor}


@router.get("/notificacoes/count")
def count_anotif(ctx: dict = Depends(get_current_aluno)):
    return {"nao_lidas": anotif_service.nao_lidas(ctx["aluno_id"])}


class AnotifRefBody(BaseModel):
    ref: str


@router.post("/notificacoes/lida")
def marcar_anotif_lida(body: AnotifRefBody, ctx: dict = Depends(get_current_aluno)):
    anotif_service.marcar_lida(ctx["aluno_id"], body.ref)
    return {"ok": True}


@router.get("/exercicios/{exercicio_id}/feed")
def feed_exercicio_aluno(exercicio_id: str, ctx: dict = Depends(get_current_aluno)):
    """Feed unificado do exercício: dores, dúvidas, correções, mídias e postagens."""
    return correcao_service.feed_exercicio(ctx["aluno_id"], exercicio_id)


@router.post("/exercicios/{exercicio_id}/postagem", status_code=201)
def criar_postagem(exercicio_id: str, body: PostagemCreate, ctx: dict = Depends(get_current_aluno)):
    """Aluno cria postagem no exercício: execução, dor, dúvida ou outro."""
    return _criar_postagem_aluno(ctx, body, exercicio_id)


@router.post("/postagens", status_code=201)
def criar_postagem_v2(body: PostagemCreate, ctx: dict = Depends(get_current_aluno)):
    """Postagem body-based: identifica o exercício pelo nome (obrigatório); `exercicio_id`
    só quando o exercício está no programa atual — permite postar em exercício histórico."""
    if not (body.exercicio_nome or "").strip():
        raise HTTPException(400, "Informe o nome do exercício.")
    return _criar_postagem_aluno(ctx, body, body.exercicio_id)


def _criar_postagem_aluno(ctx: dict, body: PostagemCreate, exercicio_id: str | None) -> dict:
    if body.tipo == PostagemTipo.CORRECAO:
        raise HTTPException(403, "Aluno não pode criar postagem do tipo CORRECAO.")
    sessao_ativa = sessao_service.get_active(ctx["aluno_id"])
    sessao_id = sessao_ativa["sessao_id"] if sessao_ativa else body.sessao_id
    item = postagem_service.criar_postagem(
        aluno_id=ctx["aluno_id"],
        exercicio_id=exercicio_id,
        exercicio_nome=body.exercicio_nome,
        tipo=body.tipo.value,
        descricao=body.descricao,
        midias=[m.model_dump() for m in body.midias],
        sessao_id=sessao_id,
        ator="ALUNO",
        personal_id=ctx["personal_id"],
    )
    pontos_service.award(ctx["aluno_id"], "POST", ctx["personal_id"], descricao=f"Post {body.tipo.value}")
    return {"ok": 1, "post_id": item["post_id"]}


class ComentarPostBody(BaseModel):
    post_sk: str
    texto: str | None = None
    midias: list[MidiaRef] = []
    post_tipo: str | None = None  # DOR | DUVIDA | EXECUCAO | CORRECAO | OUTRO

    @model_validator(mode="after")
    def ao_menos_texto_ou_midia(self):
        if not self.texto and not self.midias:
            raise ValueError("Informe um texto ou ao menos uma mídia.")
        return self


@router.post("/post/comentar", status_code=201)
def comentar_post(body: ComentarPostBody, ctx: dict = Depends(get_current_aluno)):
    """Aluno adiciona comentário (com ou sem mídia) em thread de postagem (POST#)."""
    midias = [m.model_dump() for m in body.midias]
    item = alerta_service.adicionar_comentario(ctx["aluno_id"], body.post_sk, "ALUNO", body.texto, midias)
    if not item:
        raise HTTPException(404, "Postagem não encontrada.")
    preview = body.texto or "Enviou uma mídia"
    tipo_notif = "DOR" if body.post_tipo == "DOR" else "DUVIDA"
    notif_service.criar(
        ctx["personal_id"], tipo_notif, "Novo comentário do aluno",
        preview[:120] + ("…" if len(preview) > 120 else ""),
        aluno_id=ctx["aluno_id"],
        ref_extra={"relato_sk": body.post_sk, "exercicio_id": item.get("exercicio_id"),
                   "chave": item.get("chave"), "exercicio_nome": item.get("exercicio_nome")},
    )
    pontos_service.award(ctx["aluno_id"], "COMENTARIO", ctx["personal_id"], descricao="Comentário em post")
    return {"ok": 1}


@router.get("/chat")
def chat_history(limit: int = 50, cursor: str | None = None, ctx: dict = Depends(get_current_aluno)):
    items, next_cursor = agent_service.list_chat_msgs(ctx["aluno_id"], limit, cursor)
    return {
        "items": items,
        "next_cursor": next_cursor,
        "agente_habilitado": agent_service.is_agente_habilitado(ctx["aluno_id"]),
    }


@router.post("/chat")
def chat_send(body: ChatBody, ctx: dict = Depends(get_current_aluno)):
    """Chat direto com o personal — não passa pelo agente. Registra a mensagem na thread
    e notifica o personal (dedup de 1h, igual ao canal WhatsApp)."""
    agent_service.log_direct(ctx["personal_id"], ctx["aluno_id"],
                             body.text, Ator.ALUNO, CanalOrigem.PORTAL)
    if notif_service.deve_notificar_msg_direta(ctx["personal_id"], ctx["aluno_id"]):
        notif_service.criar(
            ctx["personal_id"], "MSG_ALUNO_DIRETO", "Mensagem do aluno",
            body.text[:80], aluno_id=ctx["aluno_id"],
        )
    return {"ok": 1}


@router.post("/chat/personal", status_code=201)
def chat_send_personal(body: ChatBody, ctx: dict = Depends(get_current_aluno)):
    """Compat: caminho antigo de pergunta direta. O chat inteiro já é direto (ver /chat)."""
    return chat_send(body, ctx)


# ── Feed global do personal ─────────────────────────────────────────────────

@router.get("/feed")
def listar_feed_global(limit: int = 20, cursor: str | None = None, ctx: dict = Depends(get_current_aluno)):
    items, next_cursor = feed_global_service.listar_posts_global(
        ctx["personal_id"], aluno_id=ctx["aluno_id"], limit=limit, cursor=cursor,
    )
    return {"items": items, "next_cursor": next_cursor}


@router.get("/feed/recursos")
def listar_feed_recursos(ctx: dict = Depends(get_current_aluno)):
    """Posts educacionais (tipo RECURSO) do personal — para busca no app do aluno."""
    return feed_global_service.listar_recursos(ctx["personal_id"])


class CurtirFeedBody(BaseModel):
    post_sk: str   # "FEED#{ts}#{post_id}"


@router.post("/feed/curtir")
def curtir_feed(body: CurtirFeedBody, ctx: dict = Depends(get_current_aluno)):
    parts = body.post_sk.split("#")
    post_id = parts[-1]
    result = feed_global_service.toggle_curtida(ctx["aluno_id"], ctx["personal_id"], post_id, body.post_sk)
    return result


# ── Gamificação ─────────────────────────────────────────────────────────────

@router.get("/pontos")
def get_pontos(ctx: dict = Depends(get_current_aluno)):
    result = pontos_service.get_pontos(ctx["aluno_id"], ctx["personal_id"])
    # Inclui streak e multiplicador para o widget de pontos
    st = repo.get_item(keys.pk_aluno(ctx["aluno_id"]), keys.SK_STATS_ALUNO) or {}
    streak_atual = int(st.get("streak_atual", 0))
    result["streak_atual"] = streak_atual
    result["streak_maximo"] = int(st.get("streak_maximo", 0))
    result["multiplicador_atual"] = pontos_service.multiplicador_streak(streak_atual)
    return result


@router.get("/retrospectiva")
def retrospectiva(ano: Optional[int] = None, ctx: dict = Depends(get_current_aluno)):
    """Retrospectiva anual do aluno ("Seu 2026") — derivada das sessões do ano, com cache curto."""
    if ano is not None and not 2024 <= ano <= 2100:
        raise HTTPException(400, "Ano inválido")
    return retrospectiva_service.retrospectiva_aluno(ctx["aluno_id"], ctx.get("personal_id"), ano)


@router.get("/badges")
def listar_badges(ctx: dict = Depends(get_current_aluno)):
    return badge_service.listar_badges_aluno(ctx["aluno_id"])


@router.get("/ranking")
def get_ranking(ctx: dict = Depends(get_current_aluno)):
    ranking = pontos_service.get_ranking(ctx["personal_id"])
    aluno_id = ctx["aluno_id"]
    for r in ranking:
        r["eu"] = r.get("aluno_id") == aluno_id
        # foto_s3_key já vem denormalizada no item de ranking (pontos_service.award) — sem N+1.
        s3_key = r.get("foto_s3_key")
        r["foto_url"] = media_service.gerar_presigned_view_url(s3_key) if s3_key else None
    return ranking


# ── Metas / objetivos ────────────────────────────────────────────────────────

class MetaPropostaBody(BaseModel):
    tipo: str
    titulo: str
    descricao: str | None = None
    valor_alvo: float
    unidade: str
    exercicio_id: str | None = None
    exercicio_nome: str | None = None
    campo_medida: str | None = None
    data_limite: str | None = None


@router.get("/metas")
def listar_metas_aluno(ctx: dict = Depends(get_current_aluno)):
    return meta_service.listar(ctx["aluno_id"], status=None)


@router.post("/metas", status_code=201)
def propor_meta_aluno(body: MetaPropostaBody, ctx: dict = Depends(get_current_aluno)):
    return meta_service.criar(ctx["aluno_id"], ctx["personal_id"],
                              body.model_dump(), criado_por="ALUNO")


# ── Férias / ausências (o aluno registra os próprios períodos) ────────────────
@router.get("/ferias")
def listar_ferias_aluno(ctx: dict = Depends(get_current_aluno)):
    return ferias_service.listar(ctx["aluno_id"])


@router.post("/ferias", status_code=201)
def registrar_ferias_aluno(body: FeriasCreate, ctx: dict = Depends(get_current_aluno)):
    if body.data_fim < body.data_inicio:
        raise HTTPException(400, "data_fim não pode ser anterior a data_inicio")
    return ferias_service.criar(ctx["aluno_id"], ctx["personal_id"],
                                body.model_dump(), criado_por="ALUNO")


@router.delete("/ferias/{ts_id}", status_code=204)
def cancelar_ferias_aluno(ts_id: str, ctx: dict = Depends(get_current_aluno)):
    parts = ts_id.split("#", 1)
    if len(parts) != 2:
        raise HTTPException(400, "ts_id inválido")
    if not ferias_service.excluir(ctx["aluno_id"], parts[0], parts[1]):
        raise HTTPException(404, "Período de férias não encontrado")


@router.get("/financeiro")
def listar_cobrancas_aluno(ctx: dict = Depends(get_current_aluno)):
    """Cobranças do próprio aluno — somente leitura."""
    items, _ = financeiro_service.listar_cobrancas(
        ctx["personal_id"], ctx["aluno_id"], limit=100)
    return {"items": items}


@router.get("/financeiro/mp/configurado")
def mp_configurado_aluno(ctx: dict = Depends(get_current_aluno)):
    """Informa se o personal tem Mercado Pago configurado (sem expor o token)."""
    from app.services import mp_service
    return {"configurado": mp_service.is_configured(ctx["personal_id"])}


@router.post("/financeiro/{cobranca_id}/pix", status_code=201)
def criar_pix_aluno(cobranca_id: str, ctx: dict = Depends(get_current_aluno)):
    """Gera QR Code PIX para a cobrança. Retorna {payment_id, qr_code, qr_code_base64, expires_at}."""
    from app.services import mp_service
    from app.repositories import keys as k

    personal_id = ctx["personal_id"]
    aluno_id = ctx["aluno_id"]

    items, _ = financeiro_service.listar_cobrancas(personal_id, aluno_id, limit=100)
    cobranca = next((c for c in items if c["cobranca_id"] == cobranca_id), None)
    if not cobranca:
        raise HTTPException(404, "Cobrança não encontrada.")
    if cobranca["status"] not in ("PENDENTE", "VENCIDA"):
        raise HTTPException(400, "Apenas cobranças pendentes ou vencidas aceitam PIX.")

    aluno = repo.get_item(k.pk_aluno(aluno_id), k.SK_PROFILE) or {}
    aluno["aluno_id"] = aluno_id

    try:
        result = mp_service.criar_pix(personal_id, aluno, cobranca)
    except ValueError as exc:
        raise HTTPException(503, str(exc))
    return result


@router.get("/financeiro/pix/{payment_id}/status")
def pix_status_aluno(payment_id: str, ctx: dict = Depends(get_current_aluno)):
    """Polling de status do pagamento PIX. Retorna {payment_id, status, valor_liquido, taxa}.
    Quando approved: aciona processar_webhook para registrar o pagamento imediatamente,
    sem depender do webhook assíncrono do MP (que pode demorar ou não chegar)."""
    from app.services import mp_service

    try:
        result = mp_service.get_payment_status(ctx["personal_id"], payment_id)
    except ValueError as exc:
        raise HTTPException(503, str(exc))

    if result.get("status") == "approved":
        try:
            mp_service.processar_webhook({"action": "payment.updated", "data": {"id": payment_id}})
        except Exception:
            pass  # idempotente via MP_LOCK# — falha silenciosa não bloqueia a resposta

    return result
