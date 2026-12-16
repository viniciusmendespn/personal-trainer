"""Authorization server OAuth 2.1 do servidor MCP.

Por que um AS próprio em vez do Cognito: o user pool do projeto não tem hosted UI nem
domínio OAuth (login é 100% SRP via Amplify) e o Cognito não suporta Dynamic Client
Registration, que os conectores hospedados do claude.ai e do ChatGPT esperam. O Cognito
segue sendo a autoridade de identidade — o consentimento roda no portal, autenticado
pelo JWT que o front já injeta, e nós nunca vemos senha.

Endpoints (todos no subdomínio mcp.*, sem authorizer no gateway):
  GET  /.well-known/oauth-protected-resource     RFC 9728
  GET  /.well-known/oauth-authorization-server   RFC 8414
  POST /register                                 RFC 7591 (DCR)
  GET  /authorize                                redireciona ao consentimento no portal
  POST /token                                    code + PKCE / refresh rotativo
"""
import logging
from urllib.parse import parse_qs, urlencode, urlparse

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse

from app.config import settings
from app.mcp import tokens as mcp_tokens
from app.services import mcp_service

router = APIRouter()
log = logging.getLogger(__name__)

_SCOPES = list(mcp_tokens.SCOPES_ANUNCIADOS)          # dados + identidade
_SCOPES_DADOS = list(mcp_tokens.SCOPES_SUPORTADOS)    # os que a tela de consentimento mostra


def _erro(descricao: str, *, code: str = "invalid_request", status: int = 400) -> JSONResponse:
    return JSONResponse({"error": code, "error_description": descricao}, status_code=status)


_PAGINA_ERRO = """<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Não foi possível conectar · CoachPilot</title></head>
<body style="font-family:system-ui,sans-serif;max-width:28rem;margin:15vh auto;padding:0 1.25rem;line-height:1.5">
<h1 style="font-size:1.35rem">Não foi possível abrir a autorização</h1>
<p>O assistente enviou um pedido de conexão incompleto ou que não vale mais. Nada foi autorizado.</p>
<p><strong>Volte ao assistente e toque em Conectar de novo.</strong> Se o erro continuar, peça a ele para
criar a conexão do zero com o endereço do conector.</p></body></html>"""


def _recusar_authorize(request: Request, client_id: str, redirect_uri: str, descricao: str, *,
                       code: str, status: int = 400):
    """Nunca volta pela redirect_uri (redirect aberto). No navegador é uma pessoa lendo:
    página, não JSON cru. `state` e `code_challenge` ficam fora do log."""
    log.warning("mcp_authorize_recusado motivo=%r client_id=%r redirect_uri=%r",
                descricao, client_id[:200], redirect_uri[:200])
    if "text/html" in request.headers.get("accept", ""):
        return HTMLResponse(_PAGINA_ERRO, status_code=status, headers={"Cache-Control": "no-store"})
    return _erro(descricao, code=code, status=status)


def _redirect_permitida(cliente: dict, redirect_uri: str) -> bool:
    """Match exato, como manda a OAuth 2.1 — nada de prefixo ou wildcard, que é por onde
    entram os ataques de redirect aberto."""
    return redirect_uri in (cliente.get("redirect_uris") or [])


def _redirect_segura(uri: str) -> bool:
    """Só https, localhost (clientes desktop) ou esquema custom de app nativo."""
    p = urlparse(uri)
    if p.scheme == "https":
        return True
    if p.scheme == "http" and p.hostname in ("localhost", "127.0.0.1", "::1"):
        return True
    return bool(p.scheme) and p.scheme not in ("http", "javascript", "data", "file")


# ---------------------------------------------------------------------------
# Metadados de descoberta
# ---------------------------------------------------------------------------

_PROTECTED_RESOURCE_PATHS = [
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/mcp",
]
_AUTH_SERVER_PATHS = [
    "/.well-known/oauth-authorization-server",
    "/.well-known/oauth-authorization-server/mcp",
    "/.well-known/openid-configuration",
]


def _protected_resource_metadata() -> dict:
    return {
        "resource": mcp_tokens.resource_url(),
        "authorization_servers": [mcp_tokens.server_url()],
        "scopes_supported": _SCOPES,
        "bearer_methods_supported": ["header"],
    }


def _authorization_server_metadata() -> dict:
    base = mcp_tokens.server_url()
    return {
        "issuer": base,
        "authorization_endpoint": f"{base}/authorize",
        "token_endpoint": f"{base}/token",
        "registration_endpoint": f"{base}/register",
        "scopes_supported": _SCOPES,
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        # Exigido pela submissão de app do ChatGPT (restrição de domínio em workspace):
        # o AS precisa anunciar UserInfo e devolver `email` + `email_verified`.
        "userinfo_endpoint": f"{base}/userinfo",
        "subject_types_supported": ["public"],
        "id_token_signing_alg_values_supported": ["HS256"],
        "claims_supported": ["sub", "email", "email_verified"],
    }


for _path in _PROTECTED_RESOURCE_PATHS:
    router.add_api_route(_path, lambda: _protected_resource_metadata(), methods=["GET"])
for _path in _AUTH_SERVER_PATHS:
    router.add_api_route(_path, lambda: _authorization_server_metadata(), methods=["GET"])


@router.get("/.well-known/openai-apps-challenge", response_class=PlainTextResponse)
def openai_apps_challenge():
    """Verificação de posse do domínio na submissão de app do ChatGPT.

    A OpenAI é explícita: "The challenge endpoint must return only that plugin's
    verification token. Do not return JSON, a list of tokens, or multiple tokens." Por isso
    texto puro, um único token, sem quebra de linha. 404 enquanto não houver token
    configurado — melhor do que servir string vazia e a verificação passar por engano."""
    token = (settings.openai_apps_challenge or "").strip()
    if not token:
        return PlainTextResponse("not found", status_code=404)
    return PlainTextResponse(token, headers={"Cache-Control": "no-store"})


# ---------------------------------------------------------------------------
# Dynamic Client Registration
# ---------------------------------------------------------------------------

@router.post("/register", status_code=201)
async def register(request: Request):
    """Registro aberto, como a spec do MCP prevê. O client_id sozinho não dá acesso a
    nada: sem o consentimento de um personal logado, nenhum token é emitido."""
    try:
        body = await request.json()
    except Exception:
        return _erro("corpo JSON inválido")

    redirect_uris = body.get("redirect_uris") or []
    if not isinstance(redirect_uris, list) or not redirect_uris:
        return _erro("redirect_uris é obrigatório", code="invalid_redirect_uri")
    if len(redirect_uris) > 10:
        return _erro("redirect_uris demais", code="invalid_redirect_uri")
    for uri in redirect_uris:
        if not isinstance(uri, str) or not _redirect_segura(uri):
            return _erro(f"redirect_uri não permitida: {uri}", code="invalid_redirect_uri")

    cliente = mcp_service.registrar_cliente(
        client_name=body.get("client_name") or "Cliente MCP",
        redirect_uris=redirect_uris,
        metadata={k: body.get(k) for k in ("client_uri", "logo_uri", "software_id") if body.get(k)},
    )
    return {
        "client_id": cliente["client_id"],
        "client_name": cliente["client_name"],
        "redirect_uris": redirect_uris,
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
    }


# ---------------------------------------------------------------------------
# /authorize — entrega o usuário ao consentimento no portal
# ---------------------------------------------------------------------------

@router.get("/authorize")
def authorize(request: Request, client_id: str = "", redirect_uri: str = "", response_type: str = "code",
              code_challenge: str = "", code_challenge_method: str = "S256",
              state: str | None = None, scope: str | None = None,
              resource: str | None = None):
    cliente = mcp_service.get_cliente(client_id) if client_id else None
    if not cliente:
        return _recusar_authorize(request, client_id, redirect_uri, "client_id desconhecido",
                                  code="unauthorized_client", status=401)
    if not _redirect_permitida(cliente, redirect_uri):
        # Sem redirect confiável, o erro NÃO pode voltar pela redirect_uri.
        return _recusar_authorize(request, client_id, redirect_uri,
                                  "redirect_uri não registrada para este cliente",
                                  code="invalid_redirect_uri")

    def _volta_com_erro(code: str, descricao: str) -> RedirectResponse:
        params = {"error": code, "error_description": descricao}
        if state:
            params["state"] = state
        sep = "&" if "?" in redirect_uri else "?"
        return RedirectResponse(f"{redirect_uri}{sep}{urlencode(params)}", status_code=302)

    if response_type != "code":
        return _volta_com_erro("unsupported_response_type", "só suportamos response_type=code")
    if code_challenge_method != "S256" or not code_challenge:
        return _volta_com_erro("invalid_request", "PKCE com S256 é obrigatório")

    pedidos = (scope or " ".join(_SCOPES_DADOS)).split()
    desconhecido = [s for s in pedidos if s not in _SCOPES]
    if desconhecido:
        return _volta_com_erro("invalid_scope", f"escopos válidos: {', '.join(_SCOPES)}")
    # Um cliente que pede só `openid email` (identidade) continua precisando de acesso a
    # dado para as tools servirem para alguma coisa — nesse caso oferecemos tudo, e o
    # personal decide o que conceder na tela de consentimento.
    dados = [s for s in pedidos if s in _SCOPES_DADOS] or _SCOPES_DADOS
    identidade = [s for s in pedidos if s in mcp_tokens.SCOPES_IDENTIDADE]
    escopos = dados + identidade

    req_id = mcp_service.criar_authreq(
        client_id=client_id, client_name=cliente.get("client_name") or "Cliente MCP",
        redirect_uri=redirect_uri, code_challenge=code_challenge,
        code_challenge_method=code_challenge_method, state=state,
        scopes=escopos, resource=resource,
    )
    portal = (settings.frontend_url or "").rstrip("/")
    return RedirectResponse(f"{portal}/oauth/consent?req={req_id}", status_code=302)


# ---------------------------------------------------------------------------
# /token
# ---------------------------------------------------------------------------

@router.post("/token")
async def token(request: Request):
    # Corpo lido e parseado à mão em vez de `Form(...)`: a declaração Form do FastAPI exige
    # `python-multipart` já no import do módulo, e o /token do OAuth é sempre
    # application/x-www-form-urlencoded — não vale uma dependência nova no pacote da Lambda.
    corpo = parse_qs((await request.body()).decode("utf-8", "replace"), keep_blank_values=True)

    def campo(nome: str) -> str:
        return (corpo.get(nome) or [""])[0]

    grant_type = campo("grant_type")
    client_id = campo("client_id")
    code = campo("code")
    redirect_uri = campo("redirect_uri")
    code_verifier = campo("code_verifier")
    refresh_token = campo("refresh_token")

    if grant_type == "authorization_code":
        try:
            grant = mcp_service.resgatar_code(code, client_id, redirect_uri, code_verifier)
        except ValueError as exc:
            return _erro(str(exc), code="invalid_grant")
    elif grant_type == "refresh_token":
        try:
            grant = mcp_service.rotacionar_refresh(refresh_token, client_id)
        except ValueError as exc:
            return _erro(str(exc), code="invalid_grant")
    else:
        return _erro("grant_type não suportado", code="unsupported_grant_type")

    escopos = list(grant["scopes"])
    access, expires_in = mcp_tokens.emitir_access_token(
        grant["personal_id"], grant["conn_id"], escopos, grant["client_name"],
    )
    novo_refresh = mcp_service.emitir_refresh(
        grant["personal_id"], grant["conn_id"], grant["client_id"],
        escopos, grant["client_name"],
    )
    return JSONResponse(
        {
            "access_token": access,
            "token_type": "Bearer",
            "expires_in": expires_in,
            "refresh_token": novo_refresh,
            "scope": " ".join(escopos),
        },
        headers={"Cache-Control": "no-store", "Pragma": "no-cache"},
    )


# ---------------------------------------------------------------------------
# /userinfo — OIDC mínimo
# ---------------------------------------------------------------------------

@router.get("/userinfo")
def userinfo(request: Request):
    """Identidade do dono da conexão. Exigido pela submissão de app do ChatGPT para
    restrição de domínio em workspace: precisa devolver `email` e `email_verified`.

    Não expõe dado de aluno — só quem é o personal que autorizou. O e-mail vem do item
    da conexão, gravado no consentimento a partir do JWT do Cognito (que já verifica
    e-mail no cadastro, daí `email_verified: true`)."""
    autorizacao = request.headers.get("authorization") or ""
    if not autorizacao.lower().startswith("bearer "):
        return JSONResponse(
            {"error": "invalid_token"}, status_code=401,
            headers={"WWW-Authenticate": 'Bearer error="invalid_token"'},
        )
    try:
        tenant = mcp_service.resolver_tenant(autorizacao[7:].strip())
    except mcp_tokens.TokenInvalido as exc:
        return JSONResponse(
            {"error": "invalid_token", "error_description": str(exc)}, status_code=401,
            headers={"WWW-Authenticate": 'Bearer error="invalid_token"'},
        )

    conexao = mcp_service.get_conexao(tenant.personal_id, tenant.conn_id) or {}
    corpo = {"sub": tenant.personal_id}
    email = conexao.get("email")
    if email:
        corpo["email"] = email
        corpo["email_verified"] = True
    return JSONResponse(corpo, headers={"Cache-Control": "no-store"})
