"""Ficha de saúde (anamnese) respondida pelo aluno DENTRO do app.

É o último passo do funil único: captação (/@slug, só contato) → conversa → converter em
aluno → o aluno abre o app e responde a ficha. Nada do que já se sabe é perguntado de novo:
nome, telefone e objetivos vêm do lead; e-mail e nascimento só aparecem se o personal os pede
no template E o perfil ainda não os tem.

Sob demanda: a ficha só aparece no app depois que o personal pede (`solicitar`, botão no
perfil do aluno ou na conversão da captação). Antes disso o aluno não vê banner nenhum.

Substitui o antigo link de auto-cadastro (/cadastro?token=), que pedia tudo de novo, criava
o aluno sem conversa e era de uso único — o segundo prospect via "link inválido".
"""
from fastapi import HTTPException

from app.repositories import dynamo_repo as repo
from app.repositories import keys
from app.services import anamnese_padrao, anotif_service, notif_service
from app.utils import now_iso


def _vazio(valor) -> bool:
    return valor is None or (isinstance(valor, str) and not valor.strip())


def pendente(perguntas: list, solicitada_em: str | None, resposta: dict) -> bool:
    """A ficha só aparece para o aluno quando o PERSONAL pede (sob demanda) e enquanto não
    houver resposta posterior ao pedido. Pedir de novo depois de respondida = pedir atualização."""
    if not perguntas or not solicitada_em:
        return False
    respondida_em = resposta.get("preenchido_em") or resposta.get("atualizado_em") or ""
    if not resposta.get("respostas"):
        return True
    return str(respondida_em) < str(solicitada_em)


def solicitar(aluno_id: str, personal_id: str) -> dict:
    """O personal pede a ficha: marca o pedido no perfil e avisa o aluno no app (sino + push)."""
    agora = now_iso()
    perfil = repo.update_item_if_exists(keys.pk_aluno(aluno_id), keys.SK_PROFILE,
                                        {"ficha_solicitada_em": agora})
    if perfil is None:
        raise HTTPException(404, "Aluno não encontrado")
    anotif_service.criar(aluno_id, "FICHA_SOLICITADA", "Seu personal pediu sua ficha de saúde",
                         "Leva uns 3 minutos e é com ela que ele monta o seu treino.")
    return {"ficha_solicitada_em": agora}


def estado(aluno_id: str, personal_id: str) -> dict:
    """O que o app precisa para decidir se mostra a ficha e para renderizá-la."""
    template = anamnese_padrao.carregar_template(personal_id)
    perguntas = template.get("perguntas") or []
    resposta = repo.get_item(keys.pk_aluno(aluno_id), keys.SK_ANAMNESE_ALUNO) or {}
    perfil = repo.get_item(keys.pk_aluno(aluno_id), keys.SK_PROFILE) or {}
    solicitada_em = perfil.get("ficha_solicitada_em")
    return {
        "pendente": pendente(perguntas, solicitada_em, resposta),
        "solicitada_em": solicitada_em,
        "mensagem_boas_vindas": template.get("mensagem_boas_vindas") or "",
        "perguntas": perguntas,
        "respostas": resposta.get("respostas") or {},
        # Só pede o que falta: o que já está no perfil não volta a ser perguntado.
        "pedir_email": bool(template.get("solicitar_email")) and _vazio(perfil.get("email")),
        "pedir_nascimento": bool(template.get("solicitar_nascimento")) and _vazio(perfil.get("data_nascimento")),
    }


def responder(aluno_id: str, personal_id: str, respostas: dict,
              email: str | None = None, data_nascimento: str | None = None) -> dict:
    template = anamnese_padrao.carregar_template(personal_id)
    perguntas = template.get("perguntas") or []
    faltando = [p["label"] for p in perguntas
                if p.get("required") and _vazio(respostas.get(p["key"]))]
    if faltando:
        raise HTTPException(422, {"code": "FICHA_INCOMPLETA", "faltando": faltando,
                                  "message": "Responda as perguntas obrigatórias."})

    agora = now_iso()
    data = {"respostas": respostas, "preenchido_em": agora, "preenchido_por": "ALUNO"}
    repo.put_item(keys.pk_aluno(aluno_id), keys.SK_ANAMNESE_ALUNO, data)

    # Completa o perfil só com o que veio preenchido — nunca apaga o que o personal já pôs.
    campos = {k: v.strip() for k, v in (("email", email), ("data_nascimento", data_nascimento))
              if not _vazio(v)}
    if campos:
        repo.update_item_if_exists(keys.pk_aluno(aluno_id), keys.SK_PROFILE,
                                   {**campos, "updated_at": agora})
    repo.update_item_if_exists(keys.pk_personal(personal_id), keys.sk_aluno_pointer(aluno_id),
                               {"tem_anamnese": True})

    perfil = repo.get_item(keys.pk_aluno(aluno_id), keys.SK_PROFILE) or {}
    nome = perfil.get("nome") or "Aluno"
    notif_service.criar(personal_id, "FICHA_RESPONDIDA", f"{nome} respondeu a ficha de saúde",
                        "Confira antes de montar o treino.", aluno_id=aluno_id)
    return data
