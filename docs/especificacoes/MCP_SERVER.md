# Servidor MCP — ChatGPT, Claude e Gemini falando direto com o CoachPilot

O fluxo visual de carteira, aluno e revisão/aplicação de propostas está documentado em
[MCP_PLUGIN_VISUAL.md](MCP_PLUGIN_VISUAL.md), incluindo flags, contratos, consistência e critérios pendentes de publicação.

## Por que existe

O fluxo já existia, manual: `frontend/public/prompt-treino-aluno.md` instrui o personal a baixar o
JSON do programa (`GET /v1/alunos/{id}/treinos/exportar`), colar numa LLM junto com as regras de
ouro e reimportar o resultado (`POST .../importar`). O servidor MCP **automatiza esse copia-e-cola**
— mesmo caminho de código, sem download nem upload.

Vantagem de custo: o token de LLM é do plano do próprio personal (ChatGPT Plus, Claude Pro, Gemini).
Para nós sobra Lambda + DynamoDB.

## Arquitetura

Duas superfícies HTTP, propositalmente separadas:

| Superfície | Lambda | Auth no gateway | Conteúdo |
|---|---|---|---|
| `mcp.coachpilot.com.br` | `McpFunction` (`McpApi` própria) | nenhuma | `/.well-known/*`, `/register`, `/authorize`, `/token`, `/mcp` |
| `coachpilot.com.br/v1/mcp/*` | `ApiFunction` | Cognito | consentimento e gestão de conexões |

**Subdomínio próprio** porque o OAuth exige `/.well-known/oauth-authorization-server` na *raiz* do
issuer, e no domínio principal a `SpaRouterFunction` manda qualquer path com ponto para o S3.
O certificado `SiteCertificate` já cobre `*.coachpilot.com.br`.

**API e Lambda separadas** porque a API principal tem `DefaultAuthorizer` Cognito e um catch-all
`/{proxy+}`; e porque o tráfego vindo de LLM (rajadas longas de leitura) tem perfil oposto ao do
portal. IAM do MCP: só `DynamoDBCrudPolicy` — sem S3, sem Cognito.

### Authorization server próprio

O Cognito do projeto não tem hosted UI nem domínio OAuth (login é 100% SRP via Amplify) e não
suporta Dynamic Client Registration, que os conectores hospedados do claude.ai e do ChatGPT
esperam. Então o AS é nosso, em FastAPI — mas o Cognito segue sendo a autoridade de identidade:
o consentimento roda no portal, autenticado pelo JWT que o front já injeta, e nunca vemos senha.

```
Cliente LLM → /.well-known → /register (DCR) → /authorize
                                                  ↓ 302
                            portal /oauth/consent?req=… (login Cognito + consentimento)
                                                  ↓ code
                                              /token → access 15 min + refresh rotativo
                                                  ↓
                                          POST /mcp  Bearer …
```

### Muse (Meta)

`client_id` fixo `muse` em `mcp_service.CLIENTES_FIXOS` (redirect exata
`https://agent.meta.ai/api/hatch/oauth/callback`): às vezes o Muse não faz DCR e pede o ID à
pessoa. Espelhado em `frontend/src/lib/muse.ts`, junto da instrução que o personal cola na
conversa. `/authorize` recusado no navegador mostra página legível e loga `mcp_authorize_recusado`.

### Transporte

Streamable HTTP **stateless**, JSON-RPC escrito à mão (`app/mcp/jsonrpc.py`) — sem o SDK `mcp`,
cujo `StreamableHTTPSessionManager` exige task group no lifespan ASGI, incompatível com
`Mangum(lifespan="off")`. Responde `application/json` em vez de SSE, o que também evita o teto de
29 s do HTTP API. `GET`/`DELETE` em `/mcp` → 405. Nenhuma dependência nova.

## Isolamento de tenant

> Nenhuma tool aceita `personal_id`. Ele vem só do token.

Argumento de tool é preenchido pelo LLM, e o LLM lê conteúdo escrito por terceiros (mensagem de
aluno, anamnese, descrição de pacote da loja) — entrada não-confiável por definição.

1. `contextvars.ContextVar` preenchido apenas pelo validador do Bearer (`tokens.usando_tenant`).
2. Todo `aluno_id` vindo do LLM passa por `authz.authorize_aluno` — o mesmo guard dos routers.
   Lembrando que os dados do aluno vivem em `AL#{aluno_id}`, não sob a partição do personal:
   checar prefixo de PK não bastaria.
3. `X-Impersonate` não existe no caminho MCP.
4. `tokens.tenant_atual()` estoura se chamado fora do contexto — melhor quebrar do que servir
   dados sem saber de quem são.

Coberto por `tests/test_mcp_tenant.py`, que roda cada tool com o token do personal errado.

## Modelo de dados

| Item | PK | SK | TTL |
|---|---|---|---|
| Cliente OAuth | `MCPCLIENT#{id}` | `META` | 30 d se nunca usado |
| Requisição de autorização | `MCPAUTHREQ#{id}` | `META` | 10 min |
| Authorization code (hash) | `MCPCODE#{sha256}` | `META` | 60 s |
| Refresh token (hash) | `MCPREFRESH#{sha256}` | `META` | 30 d |
| Conexão (grant) | `PT#{personal}` | `MCPCONN#{id}` | — |
| Auditoria de escrita | `PT#{personal}` | `MCPAUDIT#{ts}#{jti}` | 180 d |
| Snapshot pré-escrita | `AL#{aluno}` | `MCPSNAP#{ts}` | 7 d |
| Quota por minuto | `PT#{personal}` | `MCPQUOTA#{minuto}` | 2 min |
| Dedup de escrita | `MCPIDEM#{sha256}` | `META` | 60 s |

Códigos e refresh tokens são guardados como SHA-256: se a tabela vazar, os tokens em trânsito não
são reutilizáveis.

**Access token**: JWT HS256 com `MCP_TOKEN_SECRET`, 15 min, `aud` = `https://mcp.…/mcp` (RFC 8707 —
é o que impede confused deputy). Sem `GetItem` no caminho quente além da checagem de revogação.

**Revogação**: o item `MCPCONN` guarda `revoked_at`, comparado com o `iat` do token — mesmo padrão
de `session_revoked_before` do `aluno_auth.py`. Refresh bloqueia na hora; o access token vive no
máximo 15 min.

## Tools

Escopos: `read` (tudo de leitura, inclusive anamnese e avaliações) e `treinos:write`. Uma conexão
só-leitura nem enxerga as tools de escrita em `tools/list`.

Leitura: `guia_de_prescricao`, `primeiros_passos`, `listar_alunos`, `detalhar_aluno`, `exportar_programa_treino`,
`listar_biblioteca_exercicios`, `historico_sessoes`, `evolucao_exercicio`, `resumo_carteira`,
`agenda_periodo`, `validar_programa_treino`.

Escrita: `criar_aluno`, `aplicar_programa_treino`, `atualizar_treino`, `desfazer_alteracao_treino`.

**Primeiro acesso** (2026-12-22): muitos personais conectavam e nunca criavam o primeiro aluno.
`primeiros_passos` devolve a etapa (`SEM_ALUNO`, `ALUNO_SEM_TREINO`, `PRONTO`), o convite (criar o
treino do próprio personal, ou escolher um aluno) e o roteiro até ver o treino no portal e no app
do aluno. As `instructions` apontam para ela e, como nem todo cliente as mostra ao modelo,
`listar_alunos`, `resumo_carteira` e `abrir_coachpilot` também convidam quando a carteira está vazia.

`criar_aluno` cadastra um por vez, pelo mesmo `criar_aluno_core` do portal (limite do plano e
telefone único, que serve de idempotência). Não busca foto do WhatsApp (esta Lambda não tem S3; o
portal sincroniza depois) e **não devolve o link do app do aluno**: ele é uma credencial
permanente, então o personal o copia na ficha do portal.

`aplicar_programa_treino` é substituição total (mesmo caminho de `POST /importar`), então:
snapshot antes de escrever, `resumo_da_mudanca` obrigatório, dedup por hash do payload em 60 s,
auditoria com o nome do cliente OAuth, notificação `MCP_ESCRITA` ao personal, e recusa de programa
vazio. Não há tool destrutiva além dessas — sem deletar aluno, sem operação em massa, sem tocar em
plano ou cobrança.

**Aluno treinando agora**: se há sessão aberta, `aplicar_programa_treino` recusa a primeira
chamada e manda o LLM contar ao personal — o treino em execução seria apagado, e quem decide é
ele. A segunda passa com `confirmar_sessao_em_andamento: true`. Não é impeditivo de verdade
porque a sessão carrega o próprio snapshot dos exercícios e o aluno termina o treino de qualquer
jeito; o que se perde é o agregado daquele treino. Mesma recusa no portal
(`DELETE /treinos/{id}` e `POST /importar` devolvem 409 `SESSAO_EM_ANDAMENTO`, com `?confirmar`
/ `confirmar` na segunda) — regra de escrita vale para os dois canais.

### Como as regras de prescrição chegam ao LLM

Por **tool** (`guia_de_prescricao`), não por `prompts/get`. Os conectores do ChatGPT não
consomem o primitivo `prompts`, e no Claude Desktop ele vira um comando que o usuário precisa
acionar à mão — servir o guia só por ali é servir para ninguém. `prompts/get montar_treino`
continua existindo, como espelho, e passa pelo mesmo renderizador.

`montar_treino_texto()` monta o texto a partir de `app/mcp/prompts/montar_treino.md`:
interpola `{{BIBLIOTECA}}` com a biblioteca deste personal (antes o placeholder ia literal
para o LLM) e `{{ENTREGA}}` com a instrução de entrega da conexão — chamar
`aplicar_programa_treino` quando há escopo de escrita, copiar e colar quando não há. O corpo
do arquivo é mantido idêntico ao do portal por `tests/test_mcp_prompt_sync.py`; o `{{ENTREGA}}`
é o que permite manter essa identidade sem que o guia do MCP mande copiar da tela.

### Validação da prescrição

`app/services/validacao_programa.py` cobre o que o Pydantic não pega: `bloco_id` órfão, AMRAP/EMOM
sem duração, PERFORMANCE sem `unidade_reps`, unidade grudada em `reps`. **Erro bloqueia a
gravação**, porque o estrago é silencioso — um `bloco_id` órfão é descartado sem erro e
`reps: "30s"` num exercício medido em calorias renderiza "30s cal" para o aluno. Avisos
(divergência de nome/vídeo contra a biblioteca, PERFORMANCE que não diz o que registrar)
voltam junto do `status: "aplicado"`.

`validar_programa_treino` roda as mesmas checagens sem gravar nada, para o LLM se corrigir
antes de escrever. Em `aplicar_programa_treino` a validação vem **antes** da chave de
idempotência: se viesse depois, uma tentativa recusada queimaria a assinatura e o retry
corrigido em menos de 60 s responderia `ja_aplicado` sem ter gravado.

Dois cuidados de calibragem, ambos travados por teste: `metrica_direcao` nasce `"MAIOR"` por
default no modelo, então cobrar `null` em FORCA reprovaria todo re-import; e a busca por nome
parecido na biblioteca compara **palavras**, não similaridade de string — medindo por
`difflib`, "remada baixa"/"remada alta" pontua igual a "agachamento"/"agachamento livre".

O módulo vive em `services/` e **não** em `mcp/` porque o import de JSON pelo portal
(`POST /v1/alunos/{id}/treinos/importar`, e `/validar` para conferir sem gravar) roda as mesmas
regras. Antes só o MCP validava, e quem colava o JSON na tela recebia o `str()` do
`ValidationError` do Pydantic — em inglês, sem dizer o campo. Regra nova vale para os dois
canais. `app/services/import_erros.py` monta a resposta comum: `problemas[]` no formato do
`Achado` e `relatorio_ia`, o texto que o personal cola de volta na conversa com a LLM.

## Decisões de produto

- **Sem gate de plano**: qualquer personal conecta, inclusive no gratuito. O controle de custo é a
  quota por minuto (`QUOTA_LIMITE_POR_MIN`, hoje 60) e o teto de `limit` das tools.
- **Escrita aplica direto**, sem fila de aprovação no portal — a revisão acontece na conversa com
  a LLM, e o `desfazer` é a rede de segurança.
- **Anamnese e avaliações são expostas** ao LLM. Isso transfere dado pessoal sensível de saúde de
  terceiro (o aluno) para operador estrangeiro: a tela de consentimento diz isso explicitamente, e
  **Termos e Política de Privacidade precisam cobrir a hipótese** (pendente — alinhar com
  `estrategia/juridico/`).

## Testar

```bash
cd backend && pytest tests/test_mcp_*.py -q
npx @modelcontextprotocol/inspector          # fecha o OAuth no navegador e lista as tools
claude mcp add --transport http coachpilot https://mcp.coachpilot.com.br/mcp
```

Depois: claude.ai → Settings → Connectors; ChatGPT → Connectors (modo desenvolvedor); Gemini CLI →
`mcpServers` no `settings.json`. No app consumidor do Gemini o suporte a conector de terceiro ainda
é limitado — o caminho suportado hoje é CLI/Vertex.
