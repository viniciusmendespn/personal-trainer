# Funil único de captação → ficha de saúde (2026-12-04)

## Problema
Existiam três portas de entrada que se sobrepunham:

| Porta | O que pedia | Problema |
|---|---|---|
| Link de captação `/@slug` | nome, WhatsApp, objetivos | ok — mas virava aluno sem ficha nenhuma |
| Link de cadastro `/cadastro?token=` (botão "Copiar link" em Alunos e na Anamnese) | nome, WhatsApp, e-mail, nascimento, objetivos **+ anamnese inteira** | token de **uso único**, mas apresentado como link para divulgar: o 2º prospect via "Link inválido ou expirado". Criava aluno ATIVO sem conversa e **sem checar o limite do plano** |
| Anamnese | só pelo link de cadastro | aluno vindo da captação ou cadastrado à mão não tinha onde responder; refazer pelo /cadastro pedia nome/telefone/objetivo de novo |

## Fluxo
1. **Contato** — `/@slug` (inalterado). Cria `LEAD#`, notifica `LEAD_NOVO`.
2. **Conversa** — tocar no WhatsApp do lead em Captação move `NOVO → EM_CONTATO`.
3. **Converter** — `POST /v1/leads/converter` (inalterado; `criar_aluno_core`, limite do plano,
   telefone único). O portal abre o modal "Próximo passo" com **Enviar app pelo WhatsApp**
   (`utils/conviteAluno.ts`, link permanente do aluno).
4. **Ficha** — no app do aluno, `FichaSaudeBanner` (topo) enquanto `GET /v1/aluno/ficha` disser
   `pendente`. `PUT /v1/aluno/ficha` grava `ANAMNESE#` (`preenchido_por: ALUNO`), completa
   e-mail/nascimento no perfil só se vierem preenchidos, marca `tem_anamnese` no ponteiro e
   notifica `FICHA_RESPONDIDA` (push leva a `/alunos/{id}`).

Regras de "não repetir": nome, telefone e objetivos nunca aparecem na ficha (vêm do lead ou do
cadastro manual). `pedir_email`/`pedir_nascimento` = toggle do template **e** campo vazio no
perfil. `pendente` = template tem perguntas **e** ainda não há respostas (do aluno ou do personal).
Obrigatória em branco → 422 `FICHA_INCOMPLETA` sem gravar; `false` em pergunta Sim/Não é resposta.

Código: `services/ficha_service.py`, `routers/aluno.py` (`/ficha`), `components/aluno/FichaSaude.tsx`,
`pages/CaptacaoPage.tsx`. Testes: `tests/test_ficha_aluno.py`.

## Legado
`POST /v1/anamnese/cadastro-link` foi removido — nenhum link novo é emitido. `GET/POST
/v1/public/anamnese` e `CadastroPage` continuam só para tokens já distribuídos (TTL 30 dias).
**Remover a partir de 2027-01-04**: endpoints públicos em `routers/anamnese.py`,
`verify/consume_cadastro_token`, `pk_cadastro_invite`, rota `/cadastro` e `CadastroPage`.
