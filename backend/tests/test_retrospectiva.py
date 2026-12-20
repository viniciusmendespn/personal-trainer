"""Retrospectiva anual — aluno e personal.

Contratos que importam:
- o dia é o LOCAL do aluno (treino das 22h de 31/12 em BRT é 2026, não 2027);
- sessão abandonada não conta;
- sequência em dias e em semanas saem das datas, não do streak all-time;
- sem avaliação, as calorias usam o peso padrão; com avaliação, o peso dela;
- o personal só enxerga a própria partição (personal_id vem do token).
"""
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.dependencies import get_current_aluno, get_current_personal_id
from app.main import app
from app.repositories import keys
from app.services import retrospectiva_service as rs

PERSONAL = "p-1"
ALUNO = "a-1"


def _sessao(fake, sid, inicio_iso, dur=3600, status="FINALIZADA", vol=1000.0, prs=None, wod=False):
    ts = f"{int(datetime.fromisoformat(inicio_iso).timestamp() * 1000) + dur * 1000:013d}"
    fake.put_item(keys.pk_aluno(ALUNO), keys.sk_sessao_hist(ts, sid), {
        "sessao_id": sid, "status": status, "data_hora_inicio": inicio_iso,
        "duracao_segundos": dur, "volume_total": vol, "novos_prs": prs or [],
        **({"scores_blocos": [{"bloco_id": "b"}]} if wod else {}),
    })


@pytest.fixture
def base(repo_fake):
    repo_fake.put_item(keys.pk_aluno(ALUNO), keys.SK_PROFILE,
                       {"aluno_id": ALUNO, "nome": "Marina Souza", "personal_id": PERSONAL,
                        "timezone": "America/Sao_Paulo"})
    repo_fake.put_item(keys.pk_personal(PERSONAL), keys.SK_PROFILE, {"nome": "Jonathan"})
    return repo_fake


def test_sequencias():
    assert rs.maior_sequencia_dias(["2026-03-01", "2026-03-02", "2026-03-03", "2026-03-10"]) == 3
    assert rs.maior_sequencia_dias([]) == 0
    # semanas: 02/03 (seg), 09/03, 16/03 seguidas; depois pula para abril
    assert rs.maior_sequencia_semanas(["2026-03-04", "2026-03-12", "2026-03-22", "2026-04-20"]) == 3


def test_aluno_dia_local_abandonada_e_calorias_padrao(base):
    _sessao(base, "s1", "2026-12-31T23:00:00-03:00")          # 2027 em UTC, 2026 local
    _sessao(base, "s2", "2026-12-30T07:00:00-03:00", prs=[
        {"exercicio_nome": "Agachamento", "carga": 100, "tipo": "FORCA", "unidade": "kg"},
        {"exercicio_nome": "Supino", "carga": 80, "tipo": "FORCA", "unidade": "kg"}])
    _sessao(base, "s3", "2026-12-29T07:00:00-03:00", status="ABANDONADA")
    _sessao(base, "s4", "2026-01-01T02:00:00+00:00")          # 31/12/2025 local → fora
    r = rs.calcular_aluno(ALUNO, PERSONAL, 2026)
    assert r["sessoes"] == 2
    assert r["dias"] == ["2026-12-30", "2026-12-31"]
    assert r["maior_sequencia_dias"] == 2
    assert r["tempo_total_segundos"] == 7200
    assert r["calorias_estimadas"] == round(2 * rs.MET_MUSCULACAO * rs.PESO_PADRAO_KG)
    assert r["pr_destaque"] == {"exercicio": "Agachamento", "carga": 100.0}
    assert r["nome"] == "Marina" and r["personal_nome"] == "Jonathan"
    assert r["dias_por_mes"][11] == 2
    assert r["disponivel"] is False   # menos de 3 sessões


def test_aluno_usa_peso_da_avaliacao_e_met_wod(base):
    base.put_item(keys.pk_aluno(ALUNO), keys.sk_avaliacao("0000000000001", "av1"),
                  {"peso": 60, "data": "2026-02-01"})
    _sessao(base, "s1", "2026-05-10T10:00:00-03:00", wod=True)
    r = rs.calcular_aluno(ALUNO, PERSONAL, 2026)
    assert r["calorias_estimadas"] == round(rs.MET_WOD * 60)


def test_aluno_grupo_favorito_e_persona(base):
    pk = keys.pk_aluno(ALUNO)
    base.put_item(pk, keys.sk_stats_week_grupo("2026-W10", "quadriceps"), {"grupo": "Quadríceps", "volume": 9000})
    base.put_item(pk, keys.sk_stats_week_grupo("2026-W11", "peito"), {"grupo": "Peito", "volume": 3000})
    base.put_item(pk, keys.sk_stats_week_grupo("2025-W50", "peito"), {"grupo": "Peito", "volume": 99999})
    for i in range(3):
        _sessao(base, f"s{i}", f"2026-06-0{i + 1}T12:00:00-03:00")
    r = rs.calcular_aluno(ALUNO, PERSONAL, 2026)
    assert r["grupo_favorito"] == "Quadríceps"
    assert r["persona"]["chave"] == "LEG_DAY"
    assert r["disponivel"] is True


def test_aluno_endpoint_usa_cache(base):
    app.dependency_overrides[get_current_aluno] = lambda: {"aluno_id": ALUNO, "personal_id": PERSONAL}
    try:
        c = TestClient(app)
        _sessao(base, "s1", "2026-06-01T12:00:00-03:00")
        assert c.get("/v1/aluno/retrospectiva?ano=2026").json()["sessoes"] == 1
        _sessao(base, "s2", "2026-06-02T12:00:00-03:00")
        assert c.get("/v1/aluno/retrospectiva?ano=2026").json()["sessoes"] == 1   # cache
        assert c.get("/v1/aluno/retrospectiva?ano=1999").status_code == 400
    finally:
        app.dependency_overrides.clear()


def test_personal(repo_fake):
    pk = keys.pk_personal(PERSONAL)
    repo_fake.put_item(pk, keys.SK_PROFILE, {"nome": "Jonathan Lima"})
    repo_fake.put_item(pk, keys.sk_aluno_pointer("a1"), {"aluno_id": "a1", "nome": "Ana", "created_at": "2026-03-01T00:00:00Z"})
    repo_fake.put_item(pk, keys.sk_aluno_pointer("a2"), {"aluno_id": "a2", "nome": "Bruno", "created_at": "2025-03-01T00:00:00Z"})
    repo_fake.put_item(pk, "STATS#D#2026-03-02", {"data": "2026-03-02", "sessoes": 2, "alunos_set": {"a1", "a2"}})
    repo_fake.put_item(pk, "STATS#D#2026-03-03", {"data": "2026-03-03", "sessoes": 1, "alunos_set": {"a1"}})
    repo_fake.put_item(pk, "STATS#D#2025-12-31", {"data": "2025-12-31", "sessoes": 9, "alunos_set": {"a2"}})
    repo_fake.put_item(pk, keys.sk_stats_fin_mes("2026-03"), {"recebido_valor": 300.0})
    repo_fake.put_item(pk, keys.sk_stats_fin_mes("2026-04"), {"recebido_valor": 150.5})
    # Outro personal: nada dele pode vazar.
    repo_fake.put_item(keys.pk_personal("p-2"), "STATS#D#2026-03-02", {"data": "2026-03-02", "sessoes": 50})

    app.dependency_overrides[get_current_personal_id] = lambda: PERSONAL
    try:
        r = TestClient(app).get("/v1/retrospectiva?ano=2026").json()
    finally:
        app.dependency_overrides.clear()
    assert r["sessoes"] == 3 and r["dias_com_treino"] == 2
    assert r["alunos_treinaram"] == 2 and r["alunos_novos"] == 1
    assert r["top_alunos"][0] == {"nome": "Ana", "dias": 2}
    assert r["receita_total"] == 450.5 and r["receita_por_mes"][2] == 300.0
    assert r["mes_favorito"] == 3 and r["maior_sequencia_dias"] == 2
    assert r["nome"] == "Jonathan"
