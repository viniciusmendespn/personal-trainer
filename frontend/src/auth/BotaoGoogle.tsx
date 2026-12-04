import { useState } from 'react'
import { Button } from '../components/ui'
import { entrarComGoogle, loginGoogleDisponivel } from './google'
import { navegadorEmbutido } from './googleRegras'

/**
 * "Continuar com Google" + o divisor "ou" — docs/especificacoes/LOGIN_GOOGLE.md.
 * Some sozinho quando o build não tem domínio de login (`VITE_COGNITO_DOMAIN`).
 *
 * ⚠️ As cores do "G" são a marca do GOOGLE, exigidas pela diretriz de botão de
 * login dele — a única cor fixa permitida aqui; o botão em volta segue os tokens.
 */
export function BotaoGoogle({ destino = '/dashboard' }: { destino?: string }) {
  const [indo, setIndo] = useState(false)
  const [erro, setErro] = useState('')
  if (!loginGoogleDisponivel()) return null

  const embutido = typeof navigator !== 'undefined' && navegadorEmbutido(navigator.userAgent)

  async function ir() {
    setErro('')
    setIndo(true)
    try {
      await entrarComGoogle(destino)
      // Sucesso = o navegador já está indo para o Google; o estado fica "indo".
    } catch {
      setIndo(false)
      setErro('Não foi possível abrir o Google. Tente de novo.')
    }
  }

  return (
    <div className="space-y-4">
      {embutido ? (
        // O Google recusa login dentro do navegador de Instagram/Facebook/TikTok
        // (`disallowed_useragent`): melhor dizer antes do que deixar a pessoa cair lá.
        <p className="rounded-lg border border-border bg-white/5 px-3 py-2 text-center text-xs text-text-secondary">
          Para continuar com o Google, abra o CoachPilot no navegador (Chrome ou Safari) pelo menu ⋯ deste app.
        </p>
      ) : (
        <Button type="button" variant="outline" className="w-full min-h-11 gap-2" onClick={ir} disabled={indo}>
          <LogoG /> {indo ? 'Abrindo o Google…' : 'Continuar com Google'}
        </Button>
      )}
      {erro && <p className="text-xs text-danger">{erro}</p>}
      <div className="flex items-center gap-3 text-xs text-text-muted" aria-hidden>
        <span className="h-px flex-1 bg-border" />
        ou
        <span className="h-px flex-1 bg-border" />
      </div>
    </div>
  )
}

function LogoG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}
