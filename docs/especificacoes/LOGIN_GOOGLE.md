# Entrar com Google — CoachPilot

Porte do módulo `padrao-projetos/modulos/login-google` (roteiro completo em
`padrao-projetos/ARCHITECTURE.md` §16.6; desenho original do Presentou, 11/2026; primeiro
porte no Reserva Leve, 12/2026). Aqui só o que é próprio do CoachPilot.

## Como funciona

1. `/login` e o passo do e-mail do `/signup` mostram **Continuar com Google** (`auth/BotaoGoogle.tsx`)
   quando o build tem `VITE_COGNITO_DOMAIN`.
2. O Amplify (`signInWithRedirect`) leva ao `https://auth.coachpilot.com.br/oauth2/authorize`
   com `identity_provider=Google`. A tela do Cognito não aparece.
3. O Google devolve ao Cognito (`/oauth2/idpresponse`). No primeiro login, o trigger `PreSignUp`
   (`backend/app/jobs/cognito_pre_cadastro.py`) faz uma de três coisas:
   - **Conta confirmada com o mesmo e-mail:** liga o Google a ela (`AdminLinkProviderForUser`).
     Fica o mesmo `sub`, com os mesmos alunos e o mesmo plano, e a senha continua valendo.
   - **Conta NÃO confirmada com o mesmo e-mail:** é **apagada** antes do vínculo. É a defesa
     contra o *pre-account takeover*: alguém cadastraria o e-mail alheio por senha e
     esperaria o dono entrar pelo Google.
   - **Nenhuma conta:** cria um usuário nativo já confirmado, com senha aleatória, e liga o
     Google a ele. "Esqueci a senha" funciona depois.
4. O Cognito volta em `/auth/google` (`RetornoGooglePage`). O `auth/google.ts` escuta o Hub no
   carregamento do módulo e faz uma navegação dura para o destino (`next` validado por
   `destinoSeguro`; o padrão é `/dashboard`).

## Específico do CoachPilot

| | |
|---|---|
| Google Cloud | projeto **CoachPilot** (`coachpilot-br`), conta `viniciusmendespn@gmail.com` |
| Redirect URI no Google | `https://auth.coachpilot.com.br/oauth2/idpresponse` |
| Callback / logout no Cognito | `https://coachpilot.com.br/auth/google` · `/login` (+ `localhost:5174`) |
| Cofre | `backend/.env.local` → `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (lidos pelo `deploy.ps1`) |
| Frontend | `frontend/.env.local` → `VITE_COGNITO_DOMAIN=auth.coachpilot.com.br` (o build lê daqui) |
| Condição no template | `TemLoginGoogle` = `CreateFrontendInfra` + `GoogleClientId` preenchido |

- **Só o portal tem o botão.** A loja (`loja.`) e o divulgador (`divulgador.`) usam o mesmo
  pool e continuam por senha. Uma conta criada pelo Google entra neles com "Esqueci a senha".
- **O cupom de indicação continua valendo.** O `/signup` grava `?ref=`/`?cupom=` no
  `localStorage` antes do clique, e o `AuthProvider` resgata na primeira sessão, seja qual for
  o meio de login.
- O admin (`admin@coachpilot.com.br`) não usa Google. O retorno manda para `/dashboard`, ou
  para o `next`, se houver.
- Navegador de Instagram, Facebook ou TikTok: o botão vira um aviso para abrir no Chrome ou
  no Safari, porque o Google recusa login ali (`disallowed_useragent`).

## Foto do perfil

A foto do Google vira o avatar do personal **uma vez**. Primeiro o trigger grava `picture` na
conta de e-mail, e nos logins seguintes o IdP a mapeia. Depois o `GET /v1/personal/me` copia a
imagem para `perfil/personal/{id}/avatar-google.*` no bucket de mídia
(`media_service.importar_foto_do_login`) e marca `foto_login_em` por escrita condicional.
Foto enviada pelo personal nunca é sobrescrita, e foto apagada não volta.

A guarda de SSRF aceita só `https` em `*.googleusercontent.com`, sem redirect, `image/*`, até
2 MB. Em impersonação nada é importado. Testes em `tests/test_foto_login.py`.

## Armadilha: entra e volta para o /login

O ID token do login federado traz `at_hash`, e o `python-jose` o recusa sem o access token
junto. Por isso `_verify_token` (`dependencies.py`) usa `verify_at_hash: False`. Sem isso, toda
chamada da API dava 401, o `api/client.ts` fazia `signOut` e voltava ao `/login`, em loop
(04/12/2026).

## Testes

- `python -m scripts.teste_login_google` (backend): roda **offline**, com stub do Cognito.
  Nunca rodar o vínculo contra o pool real.
- `npm test` (frontend): `auth/googleRegras.test.ts` cobre o navegador embutido, as
  mensagens e o `destinoSeguro`.
