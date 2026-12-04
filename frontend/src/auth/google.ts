/**
 * "Entrar com Google" — docs/especificacoes/LOGIN_GOOGLE.md.
 *
 * O botão manda o navegador direto ao Google (`identity_provider=Google` no
 * `/oauth2/authorize` do Cognito em `auth.{dominio}`), que volta em
 * `/auth/google`. Quem troca o `code` por tokens é o próprio Amplify, assim que
 * o portal carrega com `?code=` na URL; esta tela só espera o resultado.
 *
 * ⚠️ A escuta do Hub é registrada NO CARREGAMENTO DO MÓDULO, não num efeito da tela:
 * o Amplify começa a trocar o código no `Amplify.configure` (escopo de módulo do
 * `App.tsx`), antes de qualquer componente montar. Um `Hub.listen` dentro de
 * `useEffect` perderia os eventos de quem tem rede rápida. Por isso o
 * `App.tsx` importa este arquivo ANTES de configurar.
 *
 * ⚠️ Vínculo de conta: quem já tem conta com senha cai no trigger `PreSignUp`
 * (`backend/app/jobs/cognito_pre_cadastro.py`), que liga o Google a ela. Na primeira
 * vez o Cognito pode recusar com "Already found an entry" — refazemos o redirect UMA
 * vez (marca em `sessionStorage`), e na segunda o vínculo já existe.
 */
import { signInWithRedirect, signOut } from 'aws-amplify/auth'
import { Hub } from 'aws-amplify/utils'
import { destinoSeguro } from './destino'
import { ehErroDeVinculo, mensagemDoGoogle } from './googleRegras'

const CHAVE_DESTINO = 'pt:google.destino'
const CHAVE_REPETIU = 'pt:google.repetiu'

export const DOMINIO_COGNITO = import.meta.env.VITE_COGNITO_DOMAIN ?? ''

/** O botão só existe quando o build foi feito contra uma stack com login federado. */
export function loginGoogleDisponivel(): boolean {
  return DOMINIO_COGNITO !== ''
}

/** Config de OAuth do `Amplify.configure` — `undefined` sem domínio de login. */
export function configOauth() {
  if (!loginGoogleDisponivel()) return undefined
  const origem = window.location.origin
  return {
    domain: DOMINIO_COGNITO,
    scopes: ['openid', 'email', 'profile', 'aws.cognito.signin.user.admin'],
    redirectSignIn: [`${origem}/auth/google`],
    redirectSignOut: [`${origem}/login`],
    responseType: 'code' as const,
    providers: ['Google' as const],
  }
}

function lerSessao(chave: string): string | null {
  try {
    return sessionStorage.getItem(chave)
  } catch {
    return null
  }
}

function gravarSessao(chave: string, valor: string | null) {
  try {
    if (valor === null) sessionStorage.removeItem(chave)
    else sessionStorage.setItem(chave, valor)
  } catch {
    /* aba privada sem storage: segue sem a marca */
  }
}

export async function entrarComGoogle(destino: string) {
  const seguro = destinoSeguro(destino)
  // O `customState` volta pelo `state` do OAuth; a cópia em sessão cobre o retry.
  gravarSessao(CHAVE_DESTINO, seguro)
  try {
    await signInWithRedirect({ provider: 'Google', customState: seguro })
  } catch (err) {
    // Sessão vencida ainda guardada: o Amplify recusa um login novo por cima dela.
    // Mesmo remédio do `limparAntesDeEntrar` do login por senha.
    if ((err as { name?: string })?.name !== 'UserAlreadyAuthenticatedException') throw err
    await signOut()
    await signInWithRedirect({ provider: 'Google', customState: seguro })
  }
}

// ── Resultado do retorno, guardado fora do React ──────────────────────────────

export type RetornoGoogle =
  | { tipo: 'aguardando' }
  | { tipo: 'ok'; destino: string }
  | { tipo: 'repetindo' }
  | { tipo: 'erro'; mensagem: string }

let estado: RetornoGoogle = { tipo: 'aguardando' }
let destinoDoState: string | null = null
const ouvintes = new Set<() => void>()

function definir(novo: RetornoGoogle) {
  estado = novo
  ouvintes.forEach((f) => f())
}

export function assinarRetorno(f: () => void) {
  ouvintes.add(f)
  return () => {
    ouvintes.delete(f)
  }
}

export function retornoAtual(): RetornoGoogle {
  return estado
}

/** Falha do retorno — também chamada pela tela quando a URL já chega com `error`. */
export function tratarFalha(descricao: string | null | undefined) {
  if (estado.tipo === 'ok' || estado.tipo === 'repetindo') return
  if (ehErroDeVinculo(descricao) && lerSessao(CHAVE_REPETIU) !== '1') {
    gravarSessao(CHAVE_REPETIU, '1')
    definir({ tipo: 'repetindo' })
    void entrarComGoogle(lerSessao(CHAVE_DESTINO) ?? '/dashboard').catch(() =>
      definir({ tipo: 'erro', mensagem: mensagemDoGoogle(null) }),
    )
    return
  }
  definir({ tipo: 'erro', mensagem: mensagemDoGoogle(descricao) })
}

Hub.listen('auth', ({ payload }) => {
  switch (payload.event) {
    case 'customOAuthState':
      destinoDoState = String(payload.data ?? '')
      break
    case 'signInWithRedirect':
      gravarSessao(CHAVE_REPETIU, null)
      definir({ tipo: 'ok', destino: destinoSeguro(destinoDoState ?? lerSessao(CHAVE_DESTINO)) })
      gravarSessao(CHAVE_DESTINO, null)
      break
    case 'signInWithRedirect_failure': {
      const erro = (payload.data as { error?: { message?: string } } | undefined)?.error
      tratarFalha(erro?.message)
      break
    }
  }
})
