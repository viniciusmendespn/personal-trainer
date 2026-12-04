"""Foto do perfil Google vira o avatar do personal — uma vez, sem sobrescrever
(docs/especificacoes/LOGIN_GOOGLE.md)."""
from app.config import settings
from app.repositories import keys
from app.routers import personal
from app.services import media_service

FOTO = "https://lh3.googleusercontent.com/a/ACg8ocK=s96-c"
PID = "p-1"


def _perfil(repo, **campos):
    repo.put_item(keys.pk_personal(PID), keys.SK_PROFILE, {"nome": "Ana", **campos})


def test_importa_a_foto_quando_nao_ha_nenhuma(repo_fake, monkeypatch):
    _perfil(repo_fake)
    chamadas = []
    monkeypatch.setattr(media_service, "importar_foto_do_login",
                        lambda pid, url: chamadas.append(url) or "perfil/personal/p-1/avatar-google.jpg")
    monkeypatch.setattr(media_service, "gerar_presigned_view_url", lambda k: f"https://s3/{k}")

    resp = personal.get_profile(personal_id=PID, foto_login=FOTO)

    assert chamadas == [FOTO]
    assert resp["foto_url"] == "https://s3/perfil/personal/p-1/avatar-google.jpg"
    assert repo_fake.get_item(keys.pk_personal(PID), keys.SK_PROFILE)["foto_login_em"]


def test_nao_sobrescreve_foto_do_personal_nem_reimporta(repo_fake, monkeypatch):
    monkeypatch.setattr(media_service, "importar_foto_do_login",
                        lambda pid, url: (_ for _ in ()).throw(AssertionError("não deveria importar")))
    monkeypatch.setattr(media_service, "gerar_presigned_view_url", lambda k: f"https://s3/{k}")

    _perfil(repo_fake, foto_s3_key="perfil/personal/p-1/avatar.png")
    assert personal.get_profile(personal_id=PID, foto_login=FOTO)["foto_url"].endswith("avatar.png")

    # Apagou a foto depois da importação: a do Google não volta.
    _perfil(repo_fake, foto_login_em="2026-12-04T00:00:00Z")
    assert "foto_url" not in personal.get_profile(personal_id=PID, foto_login=FOTO)


def test_sem_foto_no_token_nada_acontece(repo_fake, monkeypatch):
    _perfil(repo_fake)
    monkeypatch.setattr(media_service, "importar_foto_do_login",
                        lambda pid, url: (_ for _ in ()).throw(AssertionError("não deveria importar")))
    assert "foto_url" not in personal.get_profile(personal_id=PID, foto_login=None)


def test_guarda_de_ssrf_recusa_outro_host(monkeypatch):
    monkeypatch.setattr(settings, "media_bucket_name", "bucket-teste")
    for url in ("https://169.254.169.254/latest/meta-data", "http://lh3.googleusercontent.com/a/x",
                "https://googleusercontent.com.evil.test/a", "https://evil.test/x.googleusercontent.com"):
        assert media_service.importar_foto_do_login(PID, url) is None
