# CLAUDE.md — Personal Trainer

## Projeto
SaaS serverless para gestão de personal training (alunos, treinos, avaliações, agenda).
Segue o mesmo padrão arquitetural de `wa-automation` e `gerenciador-financeiro`.
Arquitetura: **React 19 + FastAPI + DynamoDB + Cognito + AWS SAM**. Ver `docs/ARCHITECTURE.md`.

## Organização da documentação
- `docs/` — documentação técnica (ARCHITECTURE, ESPEC_TECNICA, FUNCIONAL, PERFORMANCE_ESCALA) e
  `docs/especificacoes/` (specs de features implementadas: PIX/Mercado Pago, promo codes, CrossFit)
- `estrategia/` — negócio (CUSTO_ESCALA, CONTEXTO_MARKETING, planos, pitches, programa de
  divulgadores, `juridico/` com minutas, `comercial/` com kit do time, `kit-divulgador/` com
  material externo do divulgador)
- `frontend/public/*.md` — **arquivos do sistema servidos ao usuário** (ajuda-portal, ajuda-aluno,
  prompt-cpkg, prompt-treino-aluno) — não mover nem renomear

## AWS Account
- **Mesma conta** do `gerenciador-financeiro` (conta pessoal).
- Account ID: `421219980792`
- Region: `us-east-1`
- **Profile AWS: `pessoal-hotmail`** — todos os comandos `aws`/`sam` usam `--profile pessoal-hotmail`
- Stack: `personal-trainer-prod`

> ⚠️ Não confundir com a conta do `wa-automation` (`651447471262` / profile `smartafiliado`).

## Separação de custos (requisito do projeto)
Esta conta hospeda **vários apps**. O custo deste app é rastreado de forma 100% isolada via:
- **Tag `Project: personal-trainer`** em todos os recursos (Lambda, DynamoDB, API GW, Cognito, S3, CloudFront)
- **AppRegistry Application** (`myApplications`) → dashboard de custo por app no console
- **Cost Allocation Tag `Project` ativada** em Billing (passo manual 1x — ver `docs/ARCHITECTURE.md` §12.5)

Conferir custo do mês:
```powershell
aws ce get-cost-and-usage `
  --time-period Start=2026-06-01,End=2026-07-01 --granularity MONTHLY --metrics "UnblendedCost" `
  --filter '{"Tags":{"Key":"Project","Values":["personal-trainer"]}}' `
  --group-by Type=DIMENSION,Key=SERVICE --profile pessoal-hotmail
```

Detalhes completos em **`docs/ARCHITECTURE.md` §12 — Separação de Custos**.

## Convenção de nomes (evita colisão na conta compartilhada)
| Recurso | Nome |
|---|---|
| Stack | `personal-trainer-prod` |
| DynamoDB | `personal-trainer-{stage}` |
| UserPool | `personal-trainer-users-{stage}` |
| Bucket frontend | `personal-trainer-frontend-{stage}-{accountId}` |
| Tag de custo | `Project = personal-trainer` |

## Deploy

### ⚠️ REGRA OBRIGATÓRIA — Quatro distribuições CloudFront, um bucket S3
O frontend usa **um único bucket S3** (`personal-trainer-frontend-prod-421219980792`) servido por
**quatro distribuições CloudFront separadas** (uma por app, cada uma com seu default root object
+ custom error pages 403/404 + CloudFront Function de SPA routing):

| Distribuição | ID | Domínio | HTML |
|---|---|---|---|
| Portal (personal) | `E3JZ6U88Q0GYGF` | `coachpilot.com.br` | `index.html` |
| App do aluno | `E2IHNZ34C3PI8V` | `app.coachpilot.com.br` | `aluno.html` |
| Loja (marketplace) | `EEN1FE9Z7MUEK` | `loja.coachpilot.com.br` | `loja.html` |
| Painel do divulgador | `E3T7YCMACS7AVL` | `divulgador.coachpilot.com.br` | `divulgador.html` |

O build (`npm run build`) gera os **quatro HTML** via Rollup multi-entry, cada um com seu próprio
manifest e bundle JS. **NÃO copiar index.html sobre os outros** — o build já gera cada um correto.
**Deploy de frontend: usar `.\deploy.ps1 frontend`** — ele troca os manifests, aplica as políticas
de cache corretas por tipo de arquivo e **invalida as QUATRO distribuições**. Nunca invalidar só
uma parte — as demais ficariam com cache stale.

### ⚠️ REGRA OBRIGATÓRIA — Commit antes do deploy
O SAM faz build a partir do disco local, não do git. Nunca rodar deploy com arquivos não commitados.
Sempre: `git status` → `git diff` → `git add <arquivos>` → `git commit` → `deploy`.
Nunca `git add -A` em backend/infra sem revisar o diff.

### Regra do usuário — comitar e deployar automaticamente ao final de cada tarefa
Confirmado pelo usuário (2026-06-17): ao concluir uma tarefa (backend e/ou frontend), **comitar
e fazer deploy automaticamente**, sem precisar perguntar a cada vez — o objetivo é manter tudo
sempre no ar. Isso substitui a exigência antiga de "perguntar antes de commitar backend/". Ainda
assim: sempre revisar o changeset do CloudFormation antes de executar (`--no-execute-changeset`
→ revisar → `execute-change-set`), nunca pular hooks, e pausar para perguntar se a mudança for
genuinamente arriscada/destrutiva (ex.: troca de parâmetro que apague infraestrutura).

## Conta de demonstração — como atualizar para a data de hoje
`demo@coachpilot.com.br` (portal, slug `/@demo`) é a conta usada em demos para prospects. Os dados
envelhecem: o histórico fica preso na data em que o seed rodou. Para recolar tudo em hoje:

```powershell
cd backend
.\scripts\atualizar_demo.ps1        # -Force pula a confirmação
```

Ele roda `scripts/seed_demo_conta.py --reset` (apaga e recria só essa conta). Todas as datas do
seed são relativas ao `now` da execução, então não há nada a editar — é só rodar de novo.
Preserva: login/senha, `personal_id`, slug, os 5 alunos e o cenário (pago/pendente/vencido,
2 alunos com treino vencido — `TREINOS_VENCIDOS` no seed). Troca: todos os IDs e os **links do
app do aluno** (os antigos morrem; o script imprime os novos no fim).

## Regras obrigatórias (herdadas do padrão)
- `user_id` sempre via JWT (`Depends(get_current_user_id)`) — nunca do body
- Single-table DynamoDB: PK = `USER#{user_id}`, SK = `{TIPO}#{id}`
- TTL em todos os itens temporários
- Evitar `get_item` antes de `update_item` — usar `update_item_if_exists`
- Lambda arm64, `MemorySize: 256`, `Timeout: 29`, HTTP API v2
- Enums espelhados backend ↔ frontend
- Comandos AWS sempre com `--profile pessoal-hotmail`
- Backend alterado → oferecer deploy

## ⚠️ REGRA OBRIGATÓRIA — Servidor MCP

Todo sistema novo **nasce com servidor MCP** — não é add-on nem fase 2, é base como auth.
Aqui ele está no ar em `mcp.coachpilot.com.br` (`backend/app/mcp/`, spec em
`docs/especificacoes/MCP_SERVER.md`, padrão reutilizável em `docs/ARCHITECTURE.md` §14).

Inegociáveis ao mexer nele ou ao criar um novo:
- **Nenhuma tool recebe `personal_id`/`tenant` como argumento** — vem só do token, via
  `ContextVar`. Argumento de tool é preenchido pelo LLM, que lê conteúdo escrito por alunos:
  se o tenant fosse parâmetro, prompt injection viraria acesso cross-tenant.
- Todo `aluno_id` vindo do LLM passa por `authz.authorize_aluno` — o mesmo guard dos routers.
- OAuth 2.1 com PKCE S256, DCR, code one-shot, refresh rotativo, `aud` = URL do recurso.
- Consentimento roda no portal (`/oauth/consent`), reaproveitando o login Cognito.
- Escrita: snapshot + desfazer + idempotência + auditoria + notificação. Nada em massa.
- `/token` lê o corpo com `parse_qs` — `Form(...)` exige `python-multipart`, que não está no
  `requirements.txt` e derruba o módulo inteiro no import da Lambda.
- Toda tool nova precisa entrar em `tests/test_mcp_tenant.py` com o token do tenant errado.
- **Contrato travado:** `tests/test_mcp_contrato.py` compara `tools/list`, `instructions`, prompts
  e resources com `tests/fixtures/mcp_contrato_publicado.json` (gravado de produção). Mudar nome,
  schema, descrição ou anotação de tool exige atualizar o fixture de propósito **e** Rescan/revisão
  no ChatGPT — nunca "consertar o teste" sem essa decisão.
- **UI do plugin só lê** (`frontend/src/mcp-app`, spec `docs/especificacoes/MCP_PLUGIN_VISUAL.md`).
  Ação = botão que envia texto à conversa (`pedidos` em `Workspace.tsx`): cita nome + `aluno_id`,
  só nomeia tools publicadas e pede confirmação antes de gravar. Nada de escrita própria da UI.
  Consulta visual nova entra como leitura em `app/mcp/visual_tools.py`.
- **A inteligência de prescrição chega ao LLM por tool (`guia_de_prescricao`), não por
  `prompts/get`** — o ChatGPT não consome o primitivo `prompts`. `prompts/get montar_treino`
  é espelho e usa o mesmo renderizador. Nunca citar em `instructions` algo que não seja um
  nome de tool: o LLM não consegue chamar prompt.
- O corpo de `prompts/montar_treino.md` é byte-idêntico ao de
  `frontend/public/prompt-treino-aluno.md` (`test_mcp_prompt_sync.py`). O que muda por canal
  vive nos marcadores `{{ENTREGA}}` e `{{BIBLIOTECA}}`, interpolados em `montar_treino_texto()`
  no backend e em `renderizarPromptIA()` no front — mexeu em um, mexa no outro.
- Erro semântico de programa **bloqueia** a gravação (`app/services/validacao_programa.py`), e a
  validação roda antes da chave de idempotência. Regra nova nasce como aviso até ter teste
  provando que não reprova programa legítimo — `metrica_direcao` já nasce `"MAIOR"` no modelo.
- A validação **não é do MCP**: mora em `services/` porque o import de JSON pelo portal
  (`POST /v1/alunos/{id}/treinos/importar`) roda exatamente as mesmas regras. Regra nova vale
  para os dois canais, e `tests/test_import_http.py` cobre o lado HTTP. Idem
  `validacao_pacote.py` para o `.cpkg`, que reusa as regras por-exercício daqui.

## ⚠️ REGRA OBRIGATÓRIA — DynamoDB: performance, escala e custo

Toda proposta de acesso ao DynamoDB deve seguir estes princípios **sem exceção**. Questionar qualquer padrão que os viole antes de implementar.

### Modelagem (acesso eficiente)
- **Single-table design**: uma tabela por stage, todos os tipos de item juntos.
- **Acesso por PK+SK sempre que possível** — `GetItem`/`UpdateItem` com chave completa (O(1), custo mínimo).
- **Query > Scan**: nunca usar `Scan` em produção. Se um acesso novo exige `Scan`, criar GSI ou reformular o modelo.
- **GSI só quando necessário**: cada GSI duplica storage e aumenta WCU. Criar apenas para padrões de acesso reais e frequentes.
- **Projeção de GSI**: usar `KEYS_ONLY` ou `INCLUDE` com atributos mínimos — nunca `ALL` sem justificativa.
- **Composite sort keys**: preferir SK composto (`TREINO#2026-06-30#abc123`) para suportar `begins_with` / `between` sem GSI extra.

### Capacidade e custo
- **Billing mode: PAY_PER_REQUEST** para todas as tabelas (sem provisioned capacity, sem desperdício em idle).
- **Itens pequenos**: manter itens abaixo de 4 KB sempre que possível — 1 WCU = 1 KB na escrita, itens maiores custam mais.
- **Evitar atributos grandes no item principal**: blobs, históricos longos e listas crescentes → armazenar em S3 com referência no item.
- **Listas que crescem indefinidamente** (ex.: log de sessões) → modelar como itens separados, não como atributo de lista.
- **TTL obrigatório** em itens temporários (sessões, tokens, cache) — expiração automática sem custo de `DeleteItem`.

### Operações de escrita
- **`UpdateItem` em vez de `PutItem`** para atualizações parciais — evita sobrescrever atributos não mencionados.
- **`update_item_if_exists`**: nunca fazer `GetItem` → lógica → `PutItem`; usar `ConditionExpression` no próprio `UpdateItem`.
- **Writes em batch**: para inserções em massa usar `BatchWriteItem` (até 25 itens/req); nunca loop de `PutItem` individual.
- **Evitar hot keys**: não usar chaves que concentrem todo o tráfego numa única partição (ex.: PK fixo global). Distribuir com prefixo de `user_id`.

### Leituras
- **`ProjectionExpression`** em toda query/scan que não precise de todos os atributos — reduz tamanho de resposta e RCU.
- **Consistent reads** (`ConsistentRead=True`) somente quando estritamente necessário — custa 2× RCU.
- **`BatchGetItem`** para buscar vários itens por chave em vez de N `GetItem` paralelos.
- **Paginação**: sempre tratar `LastEvaluatedKey` em Queries que possam retornar múltiplas páginas; nunca assumir resultado completo numa chamada só.

## Estado atual
**Entrar com Google no ar (2026-12-04)** — `docs/especificacoes/LOGIN_GOOGLE.md`. Cognito federado
em `auth.coachpilot.com.br`, projeto Google Cloud **CoachPilot** (`coachpilot-br`, conta
`viniciusmendespn@gmail.com`; marca verificada e publicada, app em produção). Par no cofre
`backend/.env.local` (`GOOGLE_CLIENT_ID/SECRET`, lido pelo `deploy.ps1`); o frontend lê
`VITE_COGNITO_DOMAIN` do `frontend/.env.local` — sem ele o botão some. ⚠️ O trigger `PreSignUp`
(`app/jobs/cognito_pre_cadastro.py`) **liga o Google à conta de e-mail existente** (mesmo `sub`) e
**apaga conta não confirmada** com o mesmo e-mail (pre-account takeover). Botão só no portal;
loja e divulgador seguem por senha. `teste_login_google.py` é offline — nunca contra o pool.

**Produto completo em produção** (coachpilot.com.br), em fase de aquisição dos primeiros clientes
pagantes. Módulos no ar: portal do personal, app do aluno (PWA), loja/marketplace de pacotes
(.cpkg), painel do divulgador, financeiro PIX (Mercado Pago), gamificação, push notifications,
landing com SEO. O personal conecta o Mercado Pago por **OAuth 2.0 + PKCE, com um clique**
(2026-09) — não cola mais Access Token; token se renova sozinho e a conexão tem estado
`REQUER_RECONEXAO`. Ver `docs/especificacoes/MERCADOPAGO_OAUTH.md`. O chat do app do aluno é **direto com o personal** (2026-07); o agente IA de
WhatsApp existe no backend mas é add-on por aluno, hoje "em breve" no plano (toggle escondido no
portal). **RPE não é mais registrado** (campo legado, só exibição de histórico antigo).
**Servidor MCP no ar** (2026-08) em `mcp.coachpilot.com.br` — o personal conecta o ChatGPT,
Claude ou Gemini que já paga e conversa direto com os próprios dados; gestão em
Configurações → Conexões. Pendência: termos/privacidade cobrindo o envio de dado de saúde.
Estratégia de negócio e go-to-market em `estrategia/` (ver README de lá).
Pendências técnicas conhecidas: lifecycle S3 (antes de 100 personais) e Lambda separada para o
webhook/agente (item 7 de `docs/PERFORMANCE_ESCALA.md`, adiado por decisão).
