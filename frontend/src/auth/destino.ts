/**
 * Destino depois do login (senha ou Google). Só caminho interno: `//host` e `\` virariam
 * redirect aberto. As telas de autenticação não são destino (voltariam ao login em loop).
 */
const TELAS_DE_AUTH = /^\/(login|signup|forgot-password|auth\/)/

export function destinoSeguro(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\') || TELAS_DE_AUTH.test(next)) {
    return '/dashboard'
  }
  return next
}
