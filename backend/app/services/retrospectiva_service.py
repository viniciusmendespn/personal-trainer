"""Retrospectiva anual ("Seu 2026 no CoachPilot") — do aluno e do personal.

Tudo é derivado do que já existe, sem agregado novo na escrita:
- aluno: as sessões do ano (`SESSION#{ts}` por BETWEEN, paginado), os baldes semanais por grupo
  muscular (`STATS#WG#{ano}-W..`) e as avaliações (`AVAL#`);
- personal: o agregado diário da carteira (`STATS#D#{dia}`, com `alunos_set`), os ponteiros dos
  alunos (`ALUNO#`) e o caixa mensal (`STATS#FINM#{ano-mes}`).

O resultado fica num item de cache na própria partição (`RETRO#...`) por algumas horas: a tela é
aberta várias vezes no fim do ano e recalcular cada vez releria o ano inteiro. TTL limpa o item.

Calorias são **estimativa** (MET × peso × horas). Sem avaliação com peso usamos o peso médio
de um adulto brasileiro (75 kg) — decisão de produto; a tela mostra o número com "≈".
"""
from __future__ import annotations

import time
import unicodedata
from collections import Counter
from datetime import date, datetime, timedelta, timezone

from app.models.enums import SessaoStatus
from app.repositories import dynamo_repo as repo
from app.repositories import keys
from app.services import locale_service

CACHE_S = 2 * 3600
CACHE_TTL_S = 90 * 86400
PESO_PADRAO_KG = 75.0
MET_MUSCULACAO = 5.0
MET_WOD = 8.0
MIN_SESSOES_ALUNO = 3

_PROJ_SESSAO = ["data_hora_inicio", "duracao_segundos", "volume_total", "novos_prs",
                "status", "scores_blocos"]


def ano_padrao(tz: str | None) -> int:
    """Sempre o ano corrente, no fuso de quem olha. A campanha roda de 15 a 31/12 (o app
    esconde o banner fora disso), então nunca é preciso olhar para o ano anterior."""
    return date.fromisoformat(locale_service.hoje(tz)).year


def _norm(s: str | None) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return s.lower()


def _ms(dt: datetime) -> str:
    return f"{int(dt.timestamp() * 1000):013d}"


def _cache_get(pk: str, sk: str) -> dict | None:
    item = repo.clean(repo.get_item(pk, sk))
    if item and time.time() - float(item.get("gerado_em", 0)) < CACHE_S:
        return item.get("dados")
    return None


def _cache_put(pk: str, sk: str, dados: dict) -> None:
    agora = time.time()
    repo.put_item(pk, sk, {"dados": dados, "gerado_em": int(agora), "ttl": int(agora) + CACHE_TTL_S})


# ── Sequências ──────────────────────────────────────────────────────────────

def maior_sequencia_dias(dias: list[str]) -> int:
    ds = sorted({date.fromisoformat(d) for d in dias})
    melhor = atual = 0
    anterior = None
    for d in ds:
        atual = atual + 1 if anterior and d - anterior == timedelta(days=1) else 1
        melhor = max(melhor, atual)
        anterior = d
    return melhor


def maior_sequencia_semanas(dias: list[str]) -> int:
    # Segunda-feira de cada semana com treino; semanas consecutivas distam 7 dias.
    segundas = sorted({date.fromisoformat(d) - timedelta(days=date.fromisoformat(d).weekday())
                       for d in dias})
    melhor = atual = 0
    anterior = None
    for s in segundas:
        atual = atual + 1 if anterior and s - anterior == timedelta(days=7) else 1
        melhor = max(melhor, atual)
        anterior = s
    return melhor


def _periodo(h: int) -> str:
    if h < 9:
        return "MANHA_CEDO"
    if h < 12:
        return "MANHA"
    if h < 18:
        return "TARDE"
    return "NOITE"


_PERNAS = ("perna", "quadri", "glute", "posterior", "panturr", "adutor", "abdutor")


def _persona_aluno(r: dict) -> dict:
    grupo = _norm(r.get("grupo_favorito"))
    if r["maior_sequencia_semanas"] >= 12:
        return {"chave": "CONSTANCIA", "titulo": "Máquina de constância", "emoji": "🔁",
                "texto": f"{r['maior_sequencia_semanas']} semanas seguidas sem falhar. Isso é raro."}
    if r["prs_total"] >= 15:
        return {"chave": "CACADOR_PR", "titulo": "Caçador de recordes", "emoji": "🏆",
                "texto": f"{r['prs_total']} recordes pessoais quebrados no ano."}
    if grupo and any(p in grupo for p in _PERNAS):
        return {"chave": "LEG_DAY", "titulo": "Lenda do leg day", "emoji": "🦵",
                "texto": "Enquanto muitos fogem, você fez do treino de perna o seu forte."}
    if r.get("periodo_favorito") == "MANHA_CEDO":
        return {"chave": "MADRUGADOR", "titulo": "Madrugador", "emoji": "🌅",
                "texto": "Você treinou antes de a maioria acordar."}
    if r.get("periodo_favorito") == "NOITE":
        return {"chave": "NOTURNO", "titulo": "Força da noite", "emoji": "🌙",
                "texto": "Dia cheio não foi desculpa: a noite era sua."}
    if r.get("dia_semana_favorito") in (5, 6):
        return {"chave": "FIM_DE_SEMANA", "titulo": "Guerreiro de fim de semana", "emoji": "⚔️",
                "texto": "Sábado e domingo também são dia de treino."}
    return {"chave": "DETERMINACAO", "titulo": "Pura determinação", "emoji": "💪",
            "texto": "Cada treino deste ano foi uma escolha. E você escolheu aparecer."}


# ── Aluno ───────────────────────────────────────────────────────────────────

def _peso_aluno(pk: str) -> float:
    for av in repo.clean_all(repo.query_pk_last_n(pk, keys.AVAL_PREFIX, 10)):
        try:
            p = float(av.get("peso") or 0)
        except (TypeError, ValueError):
            p = 0
        if 25 <= p <= 300:
            return p
    return PESO_PADRAO_KG


def _evolucao_corporal(pk: str, ano: int) -> dict | None:
    avs = [a for a in repo.clean_all(repo.query_pk(pk, sk_prefix=keys.AVAL_PREFIX))
           if str(a.get("data") or a.get("created_at") or "").startswith(str(ano))]
    avs.sort(key=lambda a: str(a.get("data") or a.get("created_at") or ""))
    if len(avs) < 2:
        return None
    primeira, ultima = avs[0], avs[-1]
    out: dict = {"avaliacoes": len(avs)}
    for campo in ("peso", "percentual_gordura"):
        a, b = primeira.get(campo), ultima.get(campo)
        if a is not None and b is not None:
            out[f"{campo}_inicio"] = float(a)
            out[f"{campo}_fim"] = float(b)
    return out if len(out) > 1 else None


def calcular_aluno(aluno_id: str, personal_id: str | None, ano: int) -> dict:
    pk = keys.pk_aluno(aluno_id)
    tz = locale_service.tz_do_aluno(aluno_id, personal_id)
    # Folga de 1 dia antes (fuso) e 2 depois (o ts da SK é o FINISH, até 6h após o início).
    inicio = datetime(ano, 1, 1, tzinfo=timezone.utc) - timedelta(days=1)
    fim = datetime(ano + 1, 1, 1, tzinfo=timezone.utc) + timedelta(days=2)
    itens = repo.query_between(pk, keys.sk_sessao_hist(_ms(inicio), ""),
                               keys.sk_sessao_hist(_ms(fim), ""), projection=_PROJ_SESSAO)
    peso = None
    dias: set[str] = set()
    sessoes = tempo_s = 0
    volume = calorias = 0.0
    prs: list[dict] = []
    horas: list[int] = []
    dows: Counter = Counter()
    for raw in itens:
        s = repo.clean(raw)
        if s.get("status") in (SessaoStatus.ABANDONADA.value, SessaoStatus.EM_ANDAMENTO.value):
            continue
        ini = s.get("data_hora_inicio")
        dia = locale_service.dia(ini, tz)
        if not dia or not dia.startswith(f"{ano:04d}-"):
            continue
        sessoes += 1
        dias.add(dia)
        dur = int(s.get("duracao_segundos") or 0)
        tempo_s += dur
        volume += float(s.get("volume_total") or 0)
        prs.extend(p for p in (s.get("novos_prs") or []) if isinstance(p, dict))
        if dur:
            if peso is None:
                peso = _peso_aluno(pk)
            calorias += (MET_WOD if s.get("scores_blocos") else MET_MUSCULACAO) * peso * dur / 3600
        dt = locale_service._dt(ini, tz)
        horas.append(dt.hour)
        dows[dt.weekday()] += 1

    dias_lista = sorted(dias)
    por_mes = [0] * 12
    for d in dias_lista:
        por_mes[int(d[5:7]) - 1] += 1

    grupos: Counter = Counter()
    nomes_grupo: dict[str, str] = {}
    for g in repo.clean_all(repo.query_pk(pk, sk_prefix=f"STATS#WG#{ano}-")):
        chave = _norm(g.get("grupo"))
        if not chave:
            continue
        grupos[chave] += float(g.get("volume") or 0)
        nomes_grupo.setdefault(chave, g.get("grupo"))
    top_grupos = [nomes_grupo[k] for k, _ in grupos.most_common(3)]

    # Recorde em destaque: maior carga em kg (o que dá para comparar entre exercícios).
    em_kg = [p for p in prs if (p.get("tipo") or "FORCA") != "PERFORMANCE"
             and (p.get("unidade") or "kg") == "kg" and p.get("carga")]
    destaque = max(em_kg, key=lambda p: float(p["carga"]), default=None)

    periodo = Counter(_periodo(h) for h in horas).most_common(1)
    perfil = repo.clean(repo.get_item(pk, keys.SK_PROFILE)) or {}
    pid = personal_id or perfil.get("personal_id")
    personal = repo.clean(repo.get_item(keys.pk_personal(pid), keys.SK_PROFILE)) if pid else None

    r = {
        "ano": ano,
        "nome": (perfil.get("nome") or "").split(" ")[0] or None,
        "personal_nome": (personal or {}).get("nome"),
        "sessoes": sessoes,
        "dias_treinados": len(dias_lista),
        "dias": dias_lista,
        "dias_por_mes": por_mes,
        "tempo_total_segundos": tempo_s,
        "calorias_estimadas": round(calorias),
        "volume_total_kg": round(volume),
        "prs_total": len(prs),
        "pr_destaque": ({"exercicio": destaque.get("exercicio_nome"), "carga": float(destaque["carga"])}
                        if destaque else None),
        "maior_sequencia_dias": maior_sequencia_dias(dias_lista),
        "maior_sequencia_semanas": maior_sequencia_semanas(dias_lista),
        "mes_favorito": (por_mes.index(max(por_mes)) + 1) if any(por_mes) else None,
        "dia_semana_favorito": dows.most_common(1)[0][0] if dows else None,
        "periodo_favorito": periodo[0][0] if periodo else None,
        "grupo_favorito": top_grupos[0] if top_grupos else None,
        "top_grupos": top_grupos,
        "evolucao_corporal": _evolucao_corporal(pk, ano),
        "disponivel": sessoes >= MIN_SESSOES_ALUNO,
    }
    r["persona"] = _persona_aluno(r)
    return r


def retrospectiva_aluno(aluno_id: str, personal_id: str | None, ano: int | None = None) -> dict:
    ano = ano or ano_padrao(locale_service.tz_do_aluno(aluno_id, personal_id))
    pk, sk = keys.pk_aluno(aluno_id), f"RETRO#ALUNO#{ano}"
    cache = _cache_get(pk, sk)
    if cache is not None:
        return cache
    dados = calcular_aluno(aluno_id, personal_id, ano)
    _cache_put(pk, sk, dados)
    return dados


# ── Personal ────────────────────────────────────────────────────────────────

def _persona_personal(r: dict) -> dict:
    media = r["sessoes"] / r["alunos_treinaram"] if r["alunos_treinaram"] else 0
    if r["sessoes"] >= 1000:
        return {"chave": "FABRICA", "titulo": "Fábrica de resultados", "emoji": "🏭",
                "texto": "Mais de mil treinos saíram da sua prescrição este ano."}
    if media >= 60:
        return {"chave": "CONSTANCIA", "titulo": "Mestre da constância", "emoji": "🔁",
                "texto": "Seus alunos não só começam: eles continuam."}
    if r["alunos_treinaram"] >= 20:
        return {"chave": "TIME", "titulo": "Técnico de time grande", "emoji": "📋",
                "texto": f"{r['alunos_treinaram']} alunos treinando com você em 2026."}
    if r["alunos_novos"] >= 5:
        return {"chave": "CRESCIMENTO", "titulo": "Carteira em expansão", "emoji": "🚀",
                "texto": f"{r['alunos_novos']} alunos novos chegaram este ano."}
    return {"chave": "TREINADOR", "titulo": "Treinador de verdade", "emoji": "💪",
            "texto": "Cada treino dos seus alunos tem a sua assinatura."}


def calcular_personal(personal_id: str, ano: int) -> dict:
    pk = keys.pk_personal(personal_id)
    dias: dict[str, int] = {}
    por_aluno: Counter = Counter()
    for d in repo.clean_all(repo.query_pk(pk, sk_prefix=f"STATS#D#{ano:04d}-")):
        dia = d.get("data") or ""
        n = int(d.get("sessoes") or 0)
        if not dia or n <= 0:
            continue
        dias[dia] = n
        for aid in d.get("alunos_set") or []:
            por_aluno[aid] += 1   # dias em que o aluno treinou (o set é por dia)

    ponteiros = {p.get("aluno_id"): p for p in repo.clean_all(repo.query_pk(pk, sk_prefix="ALUNO#"))
                 if p.get("aluno_id")}
    novos = sum(1 for p in ponteiros.values() if str(p.get("created_at") or "").startswith(f"{ano:04d}"))
    top = [{"nome": (ponteiros.get(aid, {}).get("nome") or "Aluno"), "dias": n}
           for aid, n in por_aluno.most_common(10) if aid in ponteiros][:3]

    por_mes = [0] * 12
    dows: Counter = Counter()
    for dia, n in dias.items():
        por_mes[int(dia[5:7]) - 1] += n
        dows[date.fromisoformat(dia).weekday()] += n
    dia_top = max(dias.items(), key=lambda kv: kv[1], default=None)

    receita_mes = [0.0] * 12
    # O mês só existe na SK (o item não repete o campo): lê do item cru, antes do clean.
    for raw in repo.query_pk(pk, sk_prefix=f"{keys.STATS_FIN_MES_PREFIX}{ano:04d}-"):
        ym = str(raw.get("SK") or "").replace(keys.STATS_FIN_MES_PREFIX, "")
        try:
            receita_mes[int(ym[5:7]) - 1] += float(raw.get("recebido_valor") or 0)
        except (ValueError, IndexError):
            continue

    perfil = repo.clean(repo.get_item(pk, keys.SK_PROFILE)) or {}
    total_sessoes = sum(dias.values())
    r = {
        "ano": ano,
        "nome": (perfil.get("nome") or "").split(" ")[0] or None,
        "sessoes": total_sessoes,
        "dias_com_treino": len(dias),
        "dias": dias,
        "sessoes_por_mes": por_mes,
        "alunos_treinaram": len(por_aluno),
        "alunos_total": len(ponteiros),
        "alunos_novos": novos,
        "top_alunos": top,
        "mes_favorito": (por_mes.index(max(por_mes)) + 1) if any(por_mes) else None,
        "dia_semana_favorito": dows.most_common(1)[0][0] if dows else None,
        "dia_recorde": {"data": dia_top[0], "sessoes": dia_top[1]} if dia_top else None,
        "maior_sequencia_dias": maior_sequencia_dias(list(dias)),
        "receita_total": round(sum(receita_mes), 2),
        "receita_por_mes": [round(v, 2) for v in receita_mes],
        "disponivel": total_sessoes > 0,
    }
    r["persona"] = _persona_personal(r)
    return r


def retrospectiva_personal(personal_id: str, ano: int | None = None) -> dict:
    ano = ano or ano_padrao(locale_service.tz_do_personal(personal_id))
    pk, sk = keys.pk_personal(personal_id), f"RETRO#PT#{ano}"
    cache = _cache_get(pk, sk)
    if cache is not None:
        return cache
    dados = calcular_personal(personal_id, ano)
    _cache_put(pk, sk, dados)
    return dados
