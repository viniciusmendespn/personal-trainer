"""Funil único: captação (só contato) → converter em aluno → ficha de saúde no app.

O que estes testes travam é a promessa ao aluno de "não preencher nada repetido": o que veio
do lead (nome, telefone, objetivos) nunca é perguntado de novo, e e-mail/nascimento só são
pedidos se o perfil ainda não os tem. E que a ficha não some do app antes de ser respondida.

A ficha é SOB DEMANDA: só aparece no app depois que o personal pede
(POST /v1/alunos/{id}/ficha/solicitar). Pedir de novo depois de respondida = pedir atualização.
"""
import pytest
from fastapi.testclient import TestClient

from app.dependencies import get_current_aluno, get_current_personal_id
from app.main import app
from app.repositories import keys
from app.services import anamnese_padrao, assinatura_service, media_service, notif_service

PERSONAL = "P1"


@pytest.fixture
def cliente(repo_fake, monkeypatch):
    monkeypatch.setattr(assinatura_service, "verificar_limite_alunos", lambda _p: None)
    monkeypatch.setattr(assinatura_service, "invalidate_alunos_bloqueados", lambda _p: None)
    monkeypatch.setattr(media_service, "buscar_foto_perfil_whatsapp", lambda *_a: None)
    notifs: list = []
    monkeypatch.setattr(notif_service, "criar", lambda *a, **k: notifs.append((a, k)))
    repo_fake.put_item(keys.pk_slug("joao"), "META", {"personal_id": PERSONAL})
    app.dependency_overrides[get_current_personal_id] = lambda: PERSONAL
    yield TestClient(app), repo_fake, notifs
    app.dependency_overrides.clear()


def _lead_vira_aluno(tc) -> str:
    r = tc.post("/v1/public/captura?slug=joao",
                json={"nome": "Ana", "telefone": "+55 (31) 99999-8888", "objetivos": ["Hipertrofia"],
                      "mensagem": "Treino de manhã"})
    assert r.status_code == 201
    ref = tc.get("/v1/leads").json()["items"][0]["ref"]
    r = tc.post("/v1/leads/converter", json={"ref": ref})
    assert r.status_code == 201
    aluno_id = r.json()["aluno_id"]
    app.dependency_overrides[get_current_aluno] = lambda: {"aluno_id": aluno_id, "personal_id": PERSONAL}
    return aluno_id


def test_lead_convertido_herda_contato_e_ficha_fica_pendente(cliente):
    tc, repo, _ = cliente
    aluno_id = _lead_vira_aluno(tc)

    perfil = repo.get_item(keys.pk_aluno(aluno_id), keys.SK_PROFILE)
    assert perfil["nome"] == "Ana"
    assert perfil["telefone"] == "5531999998888"
    assert perfil["objetivos"] == ["Hipertrofia"]

    # Sem pedido do personal, o aluno não vê a ficha.
    assert tc.get("/v1/aluno/ficha").json()["pendente"] is False
    assert tc.post(f"/v1/alunos/{aluno_id}/ficha/solicitar").status_code == 200

    ficha = tc.get("/v1/aluno/ficha").json()
    assert ficha["pendente"] is True
    assert ficha["solicitada_em"]
    assert [n for n in repo.query_pk(keys.pk_aluno(aluno_id), keys.sk_anotif("", "")[:6])
            if n.get("tipo") == "FICHA_SOLICITADA"]
    assert ficha["perguntas"]
    # Nada de nome/telefone/objetivo na ficha: já vieram do lead.
    assert not any(p["key"] in ("nome", "telefone", "objetivos") for p in ficha["perguntas"])
    assert ficha["pedir_email"] is True and ficha["pedir_nascimento"] is True


def test_nao_pede_email_nem_nascimento_que_o_perfil_ja_tem(cliente):
    tc, repo, _ = cliente
    aluno_id = _lead_vira_aluno(tc)
    repo.update_item(keys.pk_aluno(aluno_id), keys.SK_PROFILE,
                     {"email": "ana@x.com", "data_nascimento": "1990-01-01"})
    ficha = tc.get("/v1/aluno/ficha").json()
    assert ficha["pedir_email"] is False and ficha["pedir_nascimento"] is False


def _respostas_obrigatorias() -> dict:
    out = {}
    for p in anamnese_padrao.template_padrao()["perguntas"]:
        if p["required"]:
            out[p["key"]] = False if p["type"] == "BOOL" else (p.get("options") or ["não"])[0]
    return out


def test_obrigatoria_em_branco_recusa_sem_gravar(cliente):
    tc, repo, notifs = cliente
    aluno_id = _lead_vira_aluno(tc)
    resp = _respostas_obrigatorias()
    resp.pop("lesoes_dores")
    r = tc.put("/v1/aluno/ficha", json={"respostas": resp})
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == "FICHA_INCOMPLETA"
    assert repo.get_item(keys.pk_aluno(aluno_id), keys.SK_ANAMNESE_ALUNO) is None
    assert not [n for n in notifs if n[0][1] == "FICHA_RESPONDIDA"]


def test_bool_false_conta_como_respondida(cliente):
    """"Não" numa pergunta Sim/Não é resposta — não pode cair como obrigatória em branco."""
    tc, _, _ = cliente
    _lead_vira_aluno(tc)
    r = tc.put("/v1/aluno/ficha", json={"respostas": _respostas_obrigatorias()})
    assert r.status_code == 200


def test_responder_grava_completa_perfil_e_avisa_personal(cliente):
    tc, repo, notifs = cliente
    aluno_id = _lead_vira_aluno(tc)
    r = tc.put("/v1/aluno/ficha", json={"respostas": _respostas_obrigatorias(),
                                        "email": " ana@x.com ", "data_nascimento": ""})
    assert r.status_code == 200

    perfil = repo.get_item(keys.pk_aluno(aluno_id), keys.SK_PROFILE)
    assert perfil["email"] == "ana@x.com"
    assert "data_nascimento" not in perfil or not perfil["data_nascimento"]   # vazio não apaga/grava
    ponteiro = repo.get_item(keys.pk_personal(PERSONAL), keys.sk_aluno_pointer(aluno_id))
    assert ponteiro["tem_anamnese"] is True
    assert tc.get("/v1/aluno/ficha").json()["pendente"] is False
    # Pedir de novo depois de respondida = pedir atualização: volta a aparecer.
    tc.post(f"/v1/alunos/{aluno_id}/ficha/solicitar")
    assert tc.get("/v1/aluno/ficha").json()["pendente"] is True
    # O personal vê no portal a mesma resposta, marcada como do aluno.
    assert tc.get(f"/v1/alunos/{aluno_id}/anamnese").json()["preenchido_por"] == "ALUNO"
    assert [n for n in notifs if n[0][1] == "FICHA_RESPONDIDA" and n[1].get("aluno_id") == aluno_id]


def test_sem_perguntas_no_template_nao_cobra_ficha(cliente):
    tc, repo, _ = cliente
    repo.put_item(keys.pk_personal(PERSONAL), keys.SK_ANAMNESE_TEMPLATE,
                  {"perguntas": [], "mensagem_boas_vindas": "", "solicitar_email": False,
                   "solicitar_nascimento": False, "solicitar_objetivo": False,
                   "salvo_em": "2026-12-01T00:00:00+00:00"})   # vazio por escolha
    aluno_id = _lead_vira_aluno(tc)
    tc.post(f"/v1/alunos/{aluno_id}/ficha/solicitar")
    assert tc.get("/v1/aluno/ficha").json()["pendente"] is False


def test_link_de_auto_cadastro_nao_e_mais_emitido(cliente):
    tc, _, _ = cliente
    assert tc.post("/v1/anamnese/cadastro-link").status_code in (404, 405)
