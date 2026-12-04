"""Sistema de notificações do portal (ESPEC §2.2) — feed do personal na partição PT#.
Informa situações: relato de dor, treino vencendo/vencido, etc. Bell + lista no portal."""
import logging
import time

from app.repositories import dynamo_repo as repo
from app.repositories import keys
from app.utils import epoch_ms, new_id, now_iso

logger = logging.getLogger(__name__)

NOTIF_TTL_S = 30 * 24 * 3600   # notificação lida vira histórico e expira em 30 dias

_URL_MAP_PERSONAL: dict[str, str] = {
    "MSG_ALUNO":     "/notificacoes",
    "MSG_ALUNO_DIRETO": "/notificacoes",
    "PERGUNTA_DIRETA":  "/notificacoes",
    "LEAD_NOVO":     "/captacao",
    "LEMBRETE_AULA": "/agenda",
    "ASSINATURA_PAGA":      "/plano",
    "INDICACAO_RECOMPENSA": "/plano",
    "FEEDBACK_BONUS":       "/plano",
    "LOJA_PEDIDO_MANUAL":    "/loja-vendas",
    "LOJA_VENDA_PAGA":       "/loja-vendas",
    "LOJA_RESGATE_GRATIS":   "/loja-vendas",
    "LOJA_ANUNCIO_REMOVIDO": "/loja-vendas",
    "LOJA_PEDIDO_LIBERADO":  "/pacotes",
    # Sem esta entrada o push de reconexão cairia no /dashboard padrão e o personal
    # teria que caçar a tela justamente no momento em que as cobranças estão paradas.
    "MP_RECONECTAR": "/config?tab=pagamentos",
}


def criar(personal_id: str, tipo: str, titulo: str, mensagem: str,
          aluno_id: str | None = None, ref_extra: dict | None = None) -> str:
    nid = new_id()
    item = {
        "notif_id": nid, "tipo": tipo, "titulo": titulo, "mensagem": mensagem,
        "aluno_id": aluno_id, "lida": False, "data_hora": now_iso(),
        "ttl": int(time.time()) + NOTIF_TTL_S,
        **(ref_extra or {}),
    }
    repo.put_item(keys.pk_personal(personal_id), keys.sk_notif(epoch_ms(), nid), item)
    repo.increment_counter(keys.pk_personal(personal_id), keys.SK_STATS_NOTIF, "nao_lidas", 1)
    _disparar_push_personal(personal_id, titulo, mensagem, tipo, aluno_id, ref_extra)
    return nid


def _disparar_push_personal(personal_id: str, titulo: str, mensagem: str, tipo: str,
                            aluno_id: str | None = None, ref_extra: dict | None = None) -> None:
    try:
        from app.services import push_service   # import tardio — evita ciclo
        url = _URL_MAP_PERSONAL.get(tipo, "/dashboard")
        # Férias e treino concluído: levam direto ao histórico (calendário) do aluno.
        # Sessão aberta demais: mesmo destino — é de lá que o personal acompanha o treino.
        if tipo in ("FERIAS_ALUNO", "TREINO_CONCLUIDO", "SESSAO_ABERTA") and aluno_id:
            url = f"/alunos/{aluno_id}?tab=historico"
            # Treino concluído: abre a sessão exata, não só a aba. Pelo `sessao_id` e não pela
            # data — `data_hora_fim` é UTC e os dias do calendário são locais.
            sessao_id = (ref_extra or {}).get("sessao_id")
            if tipo == "TREINO_CONCLUIDO" and sessao_id:
                url += f"&sessao={sessao_id}"
        # Escrita via MCP (ChatGPT/Claude/Gemini): leva à aba de treinos do aluno alterado,
        # para o personal conferir a mudança que a LLM aplicou.
        if tipo == "MCP_ESCRITA" and aluno_id:
            url = f"/alunos/{aluno_id}?tab=treinos"
        # Ficha de saúde respondida no app: o perfil do aluno é onde ela aparece.
        if tipo == "FICHA_RESPONDIDA" and aluno_id:
            url = f"/alunos/{aluno_id}"
        push_service.send_push_personal(personal_id, titulo, mensagem, url=url, tag=tipo)
    except Exception as exc:
        logger.warning("[notif] push falhou para personal %s: %s", personal_id, exc)


def listar(personal_id: str, limit: int = 50, cursor: str | None = None,
           tipo: str | None = None) -> tuple[list[dict], str | None]:
    items, next_cursor = repo.query_pk_page(
        keys.pk_personal(personal_id), keys.NOTIF_PREFIX, limit, cursor, forward=False,
        filters={"tipo": tipo} if tipo else None,
    )
    result = [{**repo.clean(i), "ref": i["SK"]} for i in items]
    return result, next_cursor


def nao_lidas(personal_id: str) -> int:
    pk = keys.pk_personal(personal_id)
    stats = repo.get_item(pk, keys.SK_STATS_NOTIF)
    if stats is not None:
        return int(stats.get("nao_lidas", 0))
    # Lazy init: personal existente, contador ainda não criado — calcula 1x e aquece o agregado.
    items = repo.query_pk(pk, sk_prefix=keys.NOTIF_PREFIX)
    valor = sum(1 for i in items if not i.get("lida"))
    repo.update_item(pk, keys.SK_STATS_NOTIF, {"nao_lidas": valor})
    return valor


def marcar_lida(personal_id: str, ref: str) -> None:
    pk = keys.pk_personal(personal_id)
    atual = repo.get_item(pk, ref)
    if atual is None or atual.get("lida"):
        return
    repo.update_item_if_exists(
        pk, ref,
        {"lida": True, "ttl": int(time.time()) + NOTIF_TTL_S},
    )
    repo.increment_counter(pk, keys.SK_STATS_NOTIF, "nao_lidas", -1)


def deve_notificar_msg_direta(personal_id: str, aluno_id: str, janela_s: int = 3600) -> bool:
    """True na 1ª chamada dentro da janela (dedup de flood); False nas seguintes.
    Chave dedicada com TTL — substitui a varredura de NOTIF# que existia antes."""
    sk = keys.sk_dedup_msgdireto(aluno_id)
    return repo.put_item_if_absent(
        keys.pk_personal(personal_id), sk, {"ttl": int(time.time()) + janela_s}
    )


def marcar_todas(personal_id: str) -> int:
    pk = keys.pk_personal(personal_id)
    items = repo.query_pk(pk, sk_prefix=keys.NOTIF_PREFIX)
    ttl = int(time.time()) + NOTIF_TTL_S
    n = 0
    for i in items:
        if not i.get("lida"):
            repo.update_item(pk, i["SK"], {"lida": True, "ttl": ttl})
            n += 1
    repo.update_item(pk, keys.SK_STATS_NOTIF, {"nao_lidas": 0})
    return n
