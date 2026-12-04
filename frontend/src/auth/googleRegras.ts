/**
 * Regras puras do "Entrar com Google" (docs/especificacoes/LOGIN_GOOGLE.md) — sem
 * Amplify, para o vitest rodar em `node`.
 */

/**
 * Navegador embutido de app (Instagram, Facebook, TikTok…). O Google RECUSA login
 * OAuth dentro deles (`403 disallowed_useragent`) — a pessoa clicaria no botão e
 * cairia numa tela de erro do Google, sem caminho de volta. Ali o botão dá lugar a
 * um aviso para abrir no navegador.
 *
 * ⚠️ `; wv)` é a marca do Android WebView genérico, que pega os apps sem nome
 * próprio no user agent. O WhatsApp NÃO entra: no Android ele abre o navegador do
 * sistema e no iOS um SFSafariViewController, que o Google aceita.
 */
const EMBUTIDOS = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|musical_ly|Bytedance|TikTok|Snapchat|Pinterest|LinkedInApp|Twitter for|; wv\)/i

export function navegadorEmbutido(userAgent: string): boolean {
  return EMBUTIDOS.test(userAgent)
}

/**
 * Primeira entrada depois de o trigger vincular a conta: o Cognito pode responder
 * "Already found an entry for username google_…" em vez de entrar. Na segunda
 * tentativa o vínculo já existe e entra — `auth/google.ts` refaz o redirect UMA vez.
 */
export function ehErroDeVinculo(mensagem: string | null | undefined): boolean {
  return /already found an entry/i.test(mensagem ?? '')
}

/**
 * Texto para a tela a partir do `error_description` do Cognito. As recusas do
 * trigger chegam como "PreSignUp failed with error <motivo>." — o motivo já é
 * frase para gente (`cognito_pre_cadastro.py`), o prefixo técnico sai.
 */
export function mensagemDoGoogle(descricao: string | null | undefined): string {
  const bruto = (descricao ?? '').trim()
  const doTrigger = /PreSignUp failed with error (.+?)\.?\s*$/i.exec(bruto)
  if (doTrigger && !ehErroDeVinculo(bruto)) return doTrigger[1].trim().replace(/\.?$/, '.')
  if (/access_denied|cancel/i.test(bruto)) return 'Você cancelou a entrada com o Google.'
  return 'Não foi possível entrar com o Google. Tente de novo ou entre com e-mail e senha.'
}
