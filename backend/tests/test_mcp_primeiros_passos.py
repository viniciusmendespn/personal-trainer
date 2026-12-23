"""Tutorial do primeiro acesso e cadastro de aluno pelo MCP."""
import pytest

from app.config import settings
from app.mcp import tools as mcp_tools
from app.mcp import visual_tools
from app.mcp.tokens import SCOPE_READ, SCOPE_TREINOS_WRITE, Tenant, usando_tenant
from app.repositories import keys

P = "personal-novo"
ESCRITA = frozenset({SCOPE_READ, SCOPE_TREINOS_WRITE})


@pytest.fixture
def env(mcp_env, monkeypatch):
    mcp_env.put_item(keys.pk_personal(P), keys.SK_PROFILE, {"nome": "Carla Dias"})
    monkeypatch.setattr(mcp_tools.notif_service, "_disparar_push_personal", lambda *a, **k: None)
    return mcp_env


def _chamar(nome, args=None, escopos=ESCRITA, modulo=mcp_tools, personal=P):
    t = Tenant(personal_id=personal, conn_id="c", scopes=escopos, client_name="Claude", jti="j")
    with usando_tenant(t):
        return modulo.chamar_tool(nome, args or {}, t)


def _alunos(repo, personal=P):
    return repo.query_pk(keys.pk_personal(personal), "ALUNO#")


def test_carteira_vazia_convida_a_criar_o_proprio_treino(env):
    r = _chamar("primeiros_passos")["structuredContent"]
    assert r["etapa"] == "SEM_ALUNO"
    assert r["nome_do_personal"] == "Carla Dias"
    assert "seu próprio treino" in r["convite"] and "qual aluno" in r["convite"]
    roteiro = " ".join(r["roteiro"])
    assert "`criar_aluno`" in roteiro
    # Cliente que ainda não liberou `criar_aluno` precisa ter saída pelo portal.
    assert "Se essa tool não estiver" in roteiro and "https://portal.exemplo.test/alunos" in roteiro


def test_conexao_so_leitura_nao_e_mandada_gravar(env):
    r = _chamar("primeiros_passos", escopos=frozenset({SCOPE_READ}))["structuredContent"]
    roteiro = " ".join(r["roteiro"])
    assert "Chame `criar_aluno`" not in roteiro and "e chame `criar_aluno`" not in roteiro
    assert "`aplicar_programa_treino`" not in roteiro
    assert "https://portal.exemplo.test/alunos" in roteiro


def test_leituras_vazias_levam_ao_tutorial(env, monkeypatch):
    monkeypatch.setattr(settings, "mcp_ui_enabled", True)
    assert "primeiros_passos" in _chamar("listar_alunos")["structuredContent"]["primeiro_acesso"]
    assert "primeiros_passos" in _chamar("resumo_carteira")["structuredContent"]["primeiro_acesso"]
    visual = _chamar("abrir_coachpilot", modulo=visual_tools)
    assert "primeiros_passos" in visual["content"][0]["text"]
    # Busca sem resultado não é carteira vazia.
    assert "primeiro_acesso" not in _chamar("listar_alunos", {"busca": "zé"})["structuredContent"]


def test_tutorial_do_cadastro_ao_treino(env):
    r = _chamar("criar_aluno", {"nome": " Carla Dias ", "telefone": "(11) 98888-7777",
                                "objetivos": ["Hipertrofia"], "observacoes": "dor no joelho"})
    novo = r["structuredContent"]
    assert novo["status"] == "criado"
    assert novo["ver_no_portal"] == f"https://portal.exemplo.test/alunos/{novo['aluno_id']}"
    perfil = env.get_item(keys.pk_aluno(novo["aluno_id"]), keys.SK_PROFILE)
    assert (perfil["nome"], perfil["telefone"]) == ("Carla Dias", "5511988887777")
    assert perfil["personal_id"] == P

    passos = _chamar("primeiros_passos")["structuredContent"]
    assert passos["etapa"] == "ALUNO_SEM_TREINO"
    assert passos["alunos"] == [{"aluno_id": novo["aluno_id"], "nome": "Carla Dias"}]

    r = _chamar("aplicar_programa_treino", {
        "aluno_id": novo["aluno_id"], "resumo_da_mudanca": "primeiro treino",
        "programa": {"version": "1", "treinos": [{"nome": "Treino A", "exercicios": [
            {"nome": "Supino", "series_prescritas": [{"series": 3, "reps": "10"}]}]}]}})
    assert r["structuredContent"]["status"] == "aplicado"
    assert _chamar("primeiros_passos")["structuredContent"]["etapa"] == "PRONTO"


def test_repetir_a_chamada_nao_duplica(env):
    args = {"nome": "Carla", "telefone": "11988887777"}
    primeiro = _chamar("criar_aluno", args)["structuredContent"]
    segundo = _chamar("criar_aluno", {**args, "telefone": "+55 11 98888-7777"})["structuredContent"]
    assert segundo["status"] == "ja_existe"
    assert segundo["aluno_id"] == primeiro["aluno_id"]
    assert len(_alunos(env)) == 1
    assert len(env.query_pk(keys.pk_personal(P), keys.MCP_AUDIT_PREFIX)) == 1
    notificacoes = env.query_pk(keys.pk_personal(P), keys.NOTIF_PREFIX)
    assert [n["tipo"] for n in notificacoes] == ["MCP_ESCRITA"]


@pytest.mark.parametrize("telefone", ["", "98888-7777", "não sei", "12025550123", "+55 11 9888"])
def test_telefone_invalido_nao_grava(env, telefone):
    r = _chamar("criar_aluno", {"nome": "Carla", "telefone": telefone})
    assert r["isError"] is True and "telefone inválido" in r["content"][0]["text"]
    assert _alunos(env) == []


def test_telefone_de_outro_pais(env):
    r = _chamar("criar_aluno", {"nome": "Ann", "telefone": "+1 202 555 0123"})["structuredContent"]
    assert env.get_item(keys.pk_aluno(r["aluno_id"]), keys.SK_PROFILE)["telefone"] == "12025550123"


def test_limite_do_plano_vira_mensagem_clara(env):
    for i in range(3):
        _chamar("criar_aluno", {"nome": f"A{i}", "telefone": f"1198888777{i}"})
    r = _chamar("criar_aluno", {"nome": "A4", "telefone": "11988887779"})
    assert r["isError"] is True and "permite 3 alunos" in r["content"][0]["text"]
    assert len(_alunos(env)) == 3


def test_so_leitura_nao_cadastra(env):
    r = _chamar("criar_aluno", {"nome": "X", "telefone": "11988887777"}, frozenset({SCOPE_READ}))
    assert r["isError"] is True
    assert _alunos(env) == []
