import { lazy, Suspense, type ReactNode } from 'react'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Amplify } from 'aws-amplify'
// ⚠️ ANTES do Amplify.configure: registra a escuta do retorno do Google no carregamento
// do módulo (docs/especificacoes/LOGIN_GOOGLE.md).
import { configOauth } from './auth/google'

import { ThemeProvider } from './context/ThemeContext'
import { AuthProvider } from './auth/AuthProvider'
import { ProtectedRoute } from './auth/ProtectedRoute'
import { ToastProvider, ConfirmProvider } from './components/ui'
import { SplashScreen } from './components/ui/SplashScreen'
import { LoginPage } from './auth/LoginPage'
import { SignUpPage } from './auth/SignUpPage'
import { ForgotPasswordPage } from './auth/ForgotPasswordPage'
import { RetornoGooglePage } from './auth/RetornoGooglePage'
import LandingPage from './pages/landing/LandingPage'
import { PublicSeoPage } from './pages/landing/PublicSeoPage'
import { AppLayout } from './components/layout/AppLayout'
import { ErrorPage } from './pages/ErrorPage'
import { PortalErrorPage } from './pages/PortalErrorPage'
import { PrerenderFallback, prerenderDaUrlAtual } from './lib/prerenderSnapshot'
import { registrarVisita } from './utils/campanha'

// Code-splitting: cada página do portal autenticado e o app do aluno viram chunks
// separados — o aluno (link de WhatsApp, rede móvel) não baixa o JS do portal inteiro
// (PERFORMANCE_ESCALA.md §3). Imports nomeados preservados via .then(m => ({ default: ... })).
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const AlunosPage = lazy(() => import('./pages/AlunosPage').then((m) => ({ default: m.AlunosPage })))
const AgendaPage = lazy(() => import('./pages/AgendaPage').then((m) => ({ default: m.AgendaPage })))
const TemplatesPage = lazy(() => import('./pages/TemplatesPage').then((m) => ({ default: m.TemplatesPage })))
const RotinasPage = lazy(() => import('./pages/RotinasPage').then((m) => ({ default: m.RotinasPage })))
const AlunoDetailPage = lazy(() => import('./pages/AlunoDetailPage').then((m) => ({ default: m.AlunoDetailPage })))
const AlunoEvolucaoPage = lazy(() => import('./pages/AlunoEvolucaoPage').then((m) => ({ default: m.AlunoEvolucaoPage })))
const AvaliacoesPage = lazy(() => import('./pages/AvaliacoesPage').then((m) => ({ default: m.AvaliacoesPage })))
const BibliotecaPage = lazy(() => import('./pages/BibliotecaPage').then((m) => ({ default: m.BibliotecaPage })))
const ConhecimentoPage = lazy(() => import('./pages/ConhecimentoPage').then((m) => ({ default: m.ConhecimentoPage })))
const PendenciasPage = lazy(() => import('./pages/PendenciasPage').then((m) => ({ default: m.PendenciasPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const AlunoApp = lazy(() => import('./pages/AlunoApp').then((m) => ({ default: m.AlunoApp })))
const FeedGlobalPage = lazy(() => import('./pages/FeedGlobalPage').then((m) => ({ default: m.FeedGlobalPage })))
const RankingPage = lazy(() => import('./pages/RankingPage').then((m) => ({ default: m.RankingPage })))
const PersonalProfilePage = lazy(() => import('./pages/PersonalProfilePage').then((m) => ({ default: m.PersonalProfilePage })))
const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })))
const CadastroPage = lazy(() => import('./pages/CadastroPage').then((m) => ({ default: m.CadastroPage })))
const CapturaPage = lazy(() => import('./pages/CapturaPage').then((m) => ({ default: m.CapturaPage })))
const CaptacaoPage = lazy(() => import('./pages/CaptacaoPage').then((m) => ({ default: m.CaptacaoPage })))
const AjudaPage = lazy(() => import('./pages/AjudaPage').then((m) => ({ default: m.AjudaPage })))
const DivulgadoresPage = lazy(() => import('./pages/landing/DivulgadoresPage').then((m) => ({ default: m.DivulgadoresPage })))
const MediaKitPage = lazy(() => import('./pages/landing/MediaKitPage').then((m) => ({ default: m.MediaKitPage })))
const BlogIndexPage = lazy(() => import('./pages/landing/BlogPages').then((m) => ({ default: m.BlogIndexPage })))
const BlogPostPage = lazy(() => import('./pages/landing/BlogPages').then((m) => ({ default: m.BlogPostPage })))
const PlanoPage = lazy(() => import('./pages/PlanoPage').then((m) => ({ default: m.PlanoPage })))
const PacotesPage = lazy(() => import('./pages/PacotesPage').then((m) => ({ default: m.PacotesPage })))
const LojaVendedorPage = lazy(() => import('./pages/LojaVendedorPage').then((m) => ({ default: m.LojaVendedorPage })))
const FinanceiroPanelPage = lazy(() => import('./pages/FinanceiroPanelPage').then((m) => ({ default: m.FinanceiroPanelPage })))
const OAuthConsentPage = lazy(() => import('./pages/OAuthConsentPage').then((m) => ({ default: m.OAuthConsentPage })))

function PageFallback() {
  // Página pública prerenderizada: mantém o texto na tela enquanto o chunk chega
  // (o Google renderiza nesse intervalo — splash vazio virava "Soft 404")
  const prerender = prerenderDaUrlAtual()
  if (prerender) return <PrerenderFallback html={prerender} />
  return <SplashScreen src="/novo-logo-slogan-vertical-semfundo.png" srcLight="/novo-logo-slogan-vertical-brancosemfundo.png" rounded={false} />
}

function lazyPage(element: ReactNode) {
  return <Suspense fallback={<PageFallback />}>{element}</Suspense>
}

Amplify.configure({
  Auth: {
    Cognito: {
      userPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID,
      userPoolClientId: import.meta.env.VITE_COGNITO_CLIENT_ID,
      // "Continuar com Google": só existe com VITE_COGNITO_DOMAIN no build.
      ...(configOauth() ? { loginWith: { oauth: configOauth()! } } : {}),
    },
  },
})

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 60_000 },
  },
})

const router = createBrowserRouter([
  {
    errorElement: <ErrorPage />,
    children: [
      { path: '/', element: <LandingPage /> },
      { path: '/software-para-personal-trainer', element: <PublicSeoPage pageKey="software-personal-trainer" /> },
      { path: '/ia-para-personal-trainer', element: <PublicSeoPage pageKey="ia-personal-trainer" /> },
      { path: '/chatgpt-para-personal-trainer', element: <PublicSeoPage pageKey="chatgpt-personal-trainer" /> },
      { path: '/integracoes/chatgpt', element: <PublicSeoPage pageKey="integracao-chatgpt" /> },
      { path: '/app-para-personal-trainer', element: <PublicSeoPage pageKey="app-personal-trainer" /> },
      { path: '/gestao-de-alunos-personal-trainer', element: <PublicSeoPage pageKey="gestao-alunos" /> },
      { path: '/app-de-treino-para-alunos', element: <PublicSeoPage pageKey="app-treino-alunos" /> },
      { path: '/avaliacao-fisica-digital', element: <PublicSeoPage pageKey="avaliacao-fisica" /> },
      { path: '/agenda-para-personal-trainer', element: <PublicSeoPage pageKey="agenda-personal" /> },
      { path: '/whatsapp-para-personal-trainer', element: <PublicSeoPage pageKey="whatsapp-personal" /> },
      { path: '/coachpilot-vs-planilhas', element: <PublicSeoPage pageKey="coachpilot-vs-planilhas" /> },
      { path: '/precos', element: <PublicSeoPage pageKey="precos" /> },
      { path: '/faq', element: <PublicSeoPage pageKey="faq" /> },
      { path: '/sobre', element: <PublicSeoPage pageKey="sobre" /> },
      { path: '/termos', element: <PublicSeoPage pageKey="termos" /> },
      { path: '/privacidade', element: <PublicSeoPage pageKey="privacidade" /> },
      // Calculadoras públicas: /calculadoras/<slug>. Dois segmentos de propósito —
  // rota de um segmento só conviveria com o catch-all :handle de /@slug lá embaixo.
  { path: '/calculadoras', element: <PublicSeoPage pageKey="calculadoras" /> },
  { path: '/calculadoras/1rm', element: <PublicSeoPage pageKey="calculadora-1rm" /> },
  { path: '/calculadoras/dobras-cutaneas', element: <PublicSeoPage pageKey="calculadora-dobras" /> },
  { path: '/calculadoras/quanto-cobrar', element: <PublicSeoPage pageKey="calculadora-precificacao" /> },
  { path: '/calculadoras/volume-semanal', element: <PublicSeoPage pageKey="calculadora-volume" /> },
  { path: '/calculadoras/tmb-e-macros', element: <PublicSeoPage pageKey="calculadora-energia" /> },
  // slug desconhecido volta para o hub em vez de cair no ErrorPage genérico
  { path: '/calculadoras/*', element: <Navigate to="/calculadoras" replace /> },
  { path: '/blog', element: lazyPage(<BlogIndexPage />) },
      { path: '/blog/:slug', element: lazyPage(<BlogPostPage />) },
      { path: '/aluno', element: lazyPage(<AlunoApp />) },     // dev only — prod served by aluno.html bundle
      { path: '/cadastro', element: lazyPage(<CadastroPage />) },  // auto-cadastro via link de anamnese
          { path: '/login', element: <LoginPage /> },
          { path: '/signup', element: <SignUpPage /> },
          { path: '/forgot-password', element: <ForgotPasswordPage /> },
          { path: '/auth/google', element: <RetornoGooglePage /> },
          { path: '/divulgadores', element: lazyPage(<DivulgadoresPage />) },
          { path: '/midia-kit', element: lazyPage(<MediaKitPage />) },
          // Consentimento OAuth de um conector MCP (ChatGPT/Claude/Gemini). Exige login,
          // mas fica FORA do AppLayout: é uma tela de decisão, sem sidebar nem topbar.
          {
            path: '/oauth/consent',
            element: <ProtectedRoute>{lazyPage(<OAuthConsentPage />)}</ProtectedRoute>,
          },
          {
            element: (
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            ),
            children: [
              {
                // Wrapper pathless: errorElement renderiza dentro do Outlet do AppLayout,
                // mantendo sidebar e topbar intactos.
                errorElement: <PortalErrorPage />,
                children: [
                  { path: 'dashboard', element: lazyPage(<DashboardPage />) },
                  { path: 'alunos', element: lazyPage(<AlunosPage />) },
                  { path: 'captacao', element: lazyPage(<CaptacaoPage />) },
                  { path: 'agenda', element: lazyPage(<AgendaPage />) },
                  { path: 'templates', element: lazyPage(<TemplatesPage />) },
                  { path: 'rotinas', element: lazyPage(<RotinasPage />) },
                  { path: 'alunos/:alunoId', element: lazyPage(<AlunoDetailPage />) },
                  { path: 'alunos/:alunoId/evolucao', element: lazyPage(<AlunoEvolucaoPage />) },
                  { path: 'alunos/:alunoId/avaliacoes', element: lazyPage(<AvaliacoesPage />) },
                  { path: 'biblioteca', element: lazyPage(<BibliotecaPage />) },
                  { path: 'conhecimento', element: lazyPage(<ConhecimentoPage />) },
                  { path: 'pacotes', element: lazyPage(<PacotesPage />) },
                  { path: 'loja-vendas', element: lazyPage(<LojaVendedorPage />) },
                  { path: 'financeiro', element: lazyPage(<FinanceiroPanelPage />) },
                  { path: 'feed', element: lazyPage(<FeedGlobalPage />) },
                  { path: 'ranking', element: lazyPage(<RankingPage />) },
                  { path: 'notificacoes', element: lazyPage(<PendenciasPage />) },
                  { path: 'plano', element: lazyPage(<PlanoPage />) },
                  { path: 'config', element: lazyPage(<SettingsPage />) },
                  { path: 'perfil', element: lazyPage(<PersonalProfilePage />) },
                  { path: 'admin', element: lazyPage(<AdminPage />) },
                  { path: 'ajuda', element: lazyPage(<AjudaPage />) },
                ],
              },
            ],
          },
      // Página pública de captação: coachpilot.com.br/@slug. Catch-all de 1 segmento —
      // rotas estáticas acima têm precedência; a página só trata handles iniciados por '@'.
      { path: ':handle', element: lazyPage(<CapturaPage />) },
      { path: '*', element: <ErrorPage /> },
    ],
  },
])

// Visitas do site (aba Campanhas do admin — utils/campanha.ts): a carga inicial e cada
// navegação client-side. Aqui no router, e não numa página, para que a campanha possa
// apontar para qualquer rota (um artigo, uma calculadora) sem código novo. Este módulo só
// roda no navegador — o prerender é estático (scripts/prerender-public-pages.mjs).
function contarVisita(pathname: string) {
  registrarVisita({
    pathname,
    search: window.location.search,
    referrer: document.referrer,
    host: window.location.hostname,
  })
}
let caminhoContado = router.state.location.pathname
contarVisita(caminhoContado)
router.subscribe(({ location }) => {
  if (location.pathname === caminhoContado) return
  caminhoContado = location.pathname
  contarVisita(caminhoContado)
})

export default function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <ConfirmProvider>
            <AuthProvider>
              <RouterProvider router={router} />
            </AuthProvider>
          </ConfirmProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}
