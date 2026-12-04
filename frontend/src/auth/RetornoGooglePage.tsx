import { useEffect, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { Card, Spinner } from '../components/ui'
import { AuthBackground } from './AuthBackground'
import { useAuth } from './AuthProvider'
import { assinarRetorno, retornoAtual, tratarFalha } from './google'

/**
 * `/auth/google` — para onde o Cognito devolve depois do Google
 * (docs/especificacoes/LOGIN_GOOGLE.md). Quem troca o código por tokens é o
 * Amplify; esta tela só espera o resultado guardado por `auth/google.ts`.
 */
export function RetornoGooglePage() {
  const retorno = useSyncExternalStore(assinarRetorno, retornoAtual, retornoAtual)
  const { user, isLoading, isAdmin } = useAuth()

  useEffect(() => {
    if (retorno.tipo === 'ok') {
      // Navegação DURA, pelo mesmo motivo do login por senha (LoginPage): o
      // contexto de tokens do Amplify recomeça limpo.
      window.location.assign(retorno.destino)
    }
  }, [retorno])

  useEffect(() => {
    // Sem login em andamento NESTE navegador (link aberto à mão, voltar do
    // histórico), o Amplify não dispara nada: decide-se pela URL e pela sessão.
    const t = window.setTimeout(() => {
      if (retornoAtual().tipo !== 'aguardando') return
      const params = new URLSearchParams(window.location.search)
      if (params.get('error') || params.get('error_description')) {
        tratarFalha(params.get('error_description') ?? params.get('error'))
      } else if (!isLoading && user) {
        window.location.assign(isAdmin ? '/admin' : '/dashboard')
      } else if (!isLoading) {
        tratarFalha(null)
      }
    }, 8000)
    return () => window.clearTimeout(t)
  }, [user, isLoading, isAdmin])

  return (
    <AuthBackground>
      <Card variant="glass" className="w-full max-w-sm p-6 text-center shadow-[var(--shadow-card)]">
        <div className="flex items-center justify-center mb-4">
          <img src="/novo-logo-slogan-semfundo.png" alt="CoachPilot" style={{ height: 90, width: 'auto' }} />
        </div>
        {retorno.tipo === 'erro' ? (
          <div className="space-y-4">
            <p className="text-sm text-danger">{retorno.mensagem}</p>
            <Link to="/login" className="inline-flex min-h-11 items-center text-sm text-accent-hover hover:underline">
              Voltar para entrar
            </Link>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 py-4">
            <Spinner />
            <p className="text-sm text-text-secondary">Entrando com o Google…</p>
          </div>
        )}
      </Card>
    </AuthBackground>
  )
}
