import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Play, Dumbbell, TrendingUp, MessageCircle, History, Trophy, Check, ChevronDown, Video, Timer, Clock, Bell, BellRing, AlertTriangle, HelpCircle, Wrench, X, BarChart3, Camera, Newspaper, Download, UserCircle, User, Flame, Medal, ArrowLeft, Info, Repeat, Zap, AlarmClock, CalendarDays, List, Loader2 } from 'lucide-react'
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ComposedChart, Line,
} from 'recharts'
import { alunoApi, type ExSessao, type SessaoAtiva, type SessaoFinalizada, type PostGlobal, type FinishPayload, type ScoreBlocoInput } from '../api/alunoApp'
import { ScoreWodModal } from '../components/aluno/ScoreWodModal'
import { PseModal } from '../components/aluno/PseModal'
import { fmtScoreValor } from '../utils/wod'
import { usePushNotification } from '../hooks/usePushNotification'
import { SeriesPrescritasCompact, fmtPrescricaoFlat } from '../components/exercicios/SeriesPrescritasEditor'
import { AlunoSessaoDetalheCard } from '../components/historico/SessaoDetalheCard'
import { AlunoTreinoDoDiaModal } from '../components/historico/TreinoDoDiaModal'
import { RecordesList } from '../components/evolucao/RecordesList'
import { VolumeGruposChart, LegendaGrafico } from '../components/evolucao/VolumeGruposChart'
import { parseReps, repsSugeridas, sanitizeReps } from '../utils/serie'
import { alunoClient } from '../api/alunoClient'
import { FichaSaudeBanner } from '../components/aluno/FichaSaude'
import { FeedGlobalTab } from '../components/feed/FeedGlobalTab'
import { PontosWidget } from '../components/gamificacao/PontosWidget'
import { RankingList } from '../components/gamificacao/RankingList'
import { useAlunoChat, useSendAlunoChat } from '../hooks/useAlunoChat'
import { SplashScreen } from '../components/ui/SplashScreen'
import { useAlunoTimeline } from '../hooks/useAlunoTimeline'
import { ChatThread } from '../components/chat/ChatThread'
import { ChatInputBar } from '../components/chat/ChatInputBar'
import { ExercicioFeedCard } from '../components/exercicio/ExercicioFeedCard'
import { PostComposer } from '../components/exercicio/PostComposer'
import { SerieChips } from '../components/exercicio/SerieChips'
import { Button, Card, Spinner, Input, Badge, StatCard, EmptyState, SearchableSelect, SocialLinks, useToast, useConfirm, Modal, RichTextContent, ExpandableText } from '../components/ui'
import { renderMarkdownLite } from '../components/chat/markdownLite'
import { AlunoPerfilModal } from '../components/aluno/AlunoPerfilModal'
import { CronometroProvider } from '../components/aluno/CronometroProvider'
import { useCronometro } from '../components/aluno/cronometroContext'
import { CheckinPosTreino } from '../components/aluno/CheckinPosTreino'
import { FinalizarTreinoModal } from '../components/aluno/FinalizarTreinoModal'
import { CalendarioMes } from '../components/historico/CalendarioMes'
import { FeriasPanel } from '../components/historico/FeriasPanel'
import { HistoricoLista } from '../components/historico/HistoricoLista'
import { alunoFeriasApi } from '../api/ferias'
import { alunoFinanceiroApi } from '../api/financeiro'
import { PixModal } from '../components/financeiro/PixModal'
import type { BlocoTreino, Cobranca, Exercicio, ExercicioSubstituto, SeriePrescrita, Treino } from '../types'
import { normalizeTipoExercicio } from '../types'
import { formatoBlocoLabel, sufixoPrescricaoBloco, fmtPrescricaoBloco } from '../components/exercicios/BlocosTreinoEditor'
import { videoUrlComFallback } from '../utils/video'
import { feitoNaSemana, labelDiaCurto, fusoDoAparelho } from '../utils/datetime'
import { chaveExercicio } from '../utils/normalizeText'
import { lerRascunho, limparRascunhoEx, limparRascunhoSessao, salvarRascunhoEx } from '../utils/rascunhoSessao'
import { vibrar } from '../utils/haptics'
import { baixarTreinoPdf } from '../utils/baixarTreinoPdf'
import { RetroAlunoEntrada } from '../components/retro/RetroAluno'

const chartTip = {
  background: 'var(--color-surface-elevated)',
  border: '1px solid var(--color-border-strong)',
  borderRadius: 10,
  color: 'var(--color-text)',
  fontSize: 12,
}
const axisTick = { fill: 'var(--color-text-secondary)', fontSize: 12 }
/** Eixo de volume em toneladas a partir de 1000 kg: com um exercício somando em vários grupos,
 *  o total da semana passa de 5 dígitos e "10500" era cortado pela margem do eixo. */
const fmtVolumeEixo = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1).replace('.', ',')}t` : String(v))

function formatDiaCompleto(iso: string) {
  const d = new Date(iso)
  const hoje = new Date()
  const ontem = new Date(hoje)
  ontem.setDate(hoje.getDate() - 1)
  if (d.toDateString() === hoje.toDateString()) return 'hoje'
  if (d.toDateString() === ontem.toDateString()) return 'ontem'
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center gap-6 p-6 text-center text-text-secondary"
      style={{ background: 'var(--color-bg)' }}
    >
      <img src="/novo-logo-slogan-vertical-semfundo.png" alt="CoachPilot" style={{ width: 140, height: 'auto' }} />
      {children}
    </div>
  )
}

type AlunoSession = { aluno_id: string; personal_id: string; nome?: string } | null

function useAlunoSession() {
  const [session, setSession] = useState<AlunoSession>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function init() {
      const u = new URL(window.location.href)
      const code = u.searchParams.get('code')
      const token = u.searchParams.get('token')

      if (code || token) {
        window.history.replaceState({}, '', '/')
        try {
          // O fuso do aparelho vai junto: é a única chance de descobrir onde o aluno está,
          // já que ele entra por link e não passa por cadastro. O backend só usa se o perfil
          // ainda não tiver fuso — depois disso só muda por edição (docs/TIMEZONE.md §5).
          await alunoClient.post('/v1/aluno/auth/redeem', {
            ...(token ? { token } : { code }),
            timezone: fusoDoAparelho(),
          })
        } catch {
          // link inválido ou revogado; tenta usar sessão existente
        }
      }

      try {
        const { data } = await alunoClient.get<AlunoSession>('/v1/aluno/auth/me')
        setSession(data)
      } catch {
        setSession(null)
      } finally {
        setLoading(false)
      }
    }

    init()
  }, [])

  return { session, loading }
}

function NotifBell({ onNavigate, onOpenChat, onFinanceiro }: {
  onNavigate: (tab: 'evolucao' | 'historico' | 'feed', exId?: string) => void
  onOpenChat: () => void
  onFinanceiro: () => void
}) {
  const count = useQuery({
    queryKey: ['aluno-notif-count'],
    queryFn: alunoApi.notificacoesCount,
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
  const [open, setOpen] = useState(false)
  const n = count.data?.nao_lidas ?? 0
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="relative p-1 text-text-muted hover:text-text transition-colors"
        aria-label="Notificações"
      >
        <Bell size={20} />
        {n > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 rounded-full bg-danger text-[10px] font-bold text-white flex items-center justify-center px-0.5">
            {n > 9 ? '9+' : n}
          </span>
        )}
      </button>
      {open && <NotifDrawer onClose={() => setOpen(false)} onNavigate={onNavigate} onOpenChat={onOpenChat} onFinanceiro={onFinanceiro} />}
    </>
  )
}

const ANOTIF_ICON: Record<string, React.ReactNode> = {
  DOR_RESPONDIDA: <AlertTriangle size={14} className="text-danger" />,
  DUVIDA_RESPONDIDA: <HelpCircle size={14} className="text-info" />,
  MSG_PERSONAL: <MessageCircle size={14} className="text-energy" />,
  CORRECAO_EXERCICIO: <Wrench size={14} className="text-accent-hover" />,
  MIDIA_PERSONAL: <Camera size={14} className="text-info" />,
  NOVO_POST_FEED: <Newspaper size={14} className="text-accent-hover" />,
  COBRANCA_VENCER: <Clock size={14} className="text-warning" />,
  COBRANCA_VENCIDA: <AlertTriangle size={14} className="text-danger" />,
  FICHA_SOLICITADA: <Check size={14} className="text-energy" />,
}

const DEEP_LINK_TIPOS = ['DOR_RESPONDIDA', 'DUVIDA_RESPONDIDA', 'CORRECAO_EXERCICIO', 'MIDIA_PERSONAL']
const TAPPABLE_TIPOS = [...DEEP_LINK_TIPOS, 'MSG_PERSONAL', 'NOVO_POST_FEED', 'COBRANCA_VENCER', 'COBRANCA_VENCIDA']
const FINANCEIRO_TIPOS = ['COBRANCA_VENCER', 'COBRANCA_VENCIDA']

function NotifDrawer({ onClose, onNavigate, onOpenChat, onFinanceiro }: {
  onClose: () => void
  onNavigate: (tab: 'evolucao' | 'historico' | 'feed', exId?: string) => void
  onOpenChat: () => void
  onFinanceiro: () => void
}) {
  const qc = useQueryClient()

  const notifs = useQuery({
    queryKey: ['aluno-notifs'],
    queryFn: () => alunoApi.notificacoes({ limit: 30 }),
  })
  const items = notifs.data?.items ?? []

  async function handleClick(n: typeof items[number]) {
    if (!n.lida) {
      await alunoApi.marcarNotificacaoLida(n.ref)
      qc.invalidateQueries({ queryKey: ['aluno-notifs'] })
      qc.invalidateQueries({ queryKey: ['aluno-notif-count'] })
    }
    if (n.tipo === 'MSG_PERSONAL') {
      onOpenChat()
      onClose()
    } else if (n.tipo === 'NOVO_POST_FEED') {
      onNavigate('feed')
      onClose()
    } else if (FINANCEIRO_TIPOS.includes(n.tipo)) {
      onFinanceiro()
      onClose()
    } else if (DEEP_LINK_TIPOS.includes(n.tipo) && (n.chave || n.exercicio_id)) {
      // Preferir a chave (nome canônico, estável); id legado é resolvido pela Evolucao.
      onNavigate('evolucao', n.chave ?? n.exercicio_id)
      onClose()
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col" onClick={onClose}>
      <div className="flex-1" />
      <div
        className="bg-surface-elevated rounded-t-2xl shadow-lg max-h-[70vh] flex flex-col"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <h2 className="font-semibold text-sm">Notificações</h2>
          <button onClick={onClose} className="text-text-muted hover:text-text"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto flex-1 divide-y divide-border">
          {notifs.isLoading && <div className="flex justify-center py-6"><Spinner /></div>}
          {!notifs.isLoading && !items.length && (
            <p className="text-sm text-text-muted text-center py-8">Nenhuma notificação ainda.</p>
          )}
          {items.map((n) => (
            <button
              key={n.ref}
              className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors hover:bg-white/5 ${n.lida ? 'opacity-60' : ''}`}
              onClick={() => handleClick(n)}
            >
              <div className="mt-0.5 shrink-0">{ANOTIF_ICON[n.tipo] ?? <Bell size={14} className="text-text-muted" />}</div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-text leading-tight">{n.titulo}</p>
                <p className="text-xs text-text-secondary mt-0.5 line-clamp-2">{n.mensagem}</p>
                <p className="text-[10px] text-text-muted mt-1">{new Date(n.data_hora).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</p>
                {TAPPABLE_TIPOS.includes(n.tipo) && (
                  <p className="text-[10px] text-accent-hover mt-0.5">Toque para ver</p>
                )}
              </div>
              {!n.lida && <span className="w-2 h-2 rounded-full bg-energy shrink-0 mt-1.5" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

const FAQ_ALUNO = [
  { q: 'Como inicio meu treino do dia?', a: 'Na aba Treino, toque em "Ver treino" para conferir os exercícios e depois em "Iniciar Treino", o botão que fica sempre visível na parte de baixo da tela.' },
  { q: 'Como registro o peso e as repetições?', a: 'Com a sessão ativa, toque em "Registrar reps e carga" no exercício. As repetições já vêm como seu personal prescreveu: corrija se fez diferente, informe a carga (kg) de cada série e toque em "Registrar".' },
  { q: 'Posso ver o treino sem internet?', a: 'Sim. Na aba Treino, toque em "Ver treino" e depois em "PDF", no canto superior. Salve o arquivo no celular, anote nele ou onde preferir e registre no app quando tiver internet.' },
  { q: 'Como vejo meu histórico de treinos?', a: 'Acesse a aba "Histórico" na barra inferior. Lá estão todas as suas sessões finalizadas com data, exercícios e séries.' },
  { q: 'Como funcionam os pontos?', a: 'Você ganha pontos por série (1pt), sessão finalizada (8pt), sessão 100% completa (+7pt), novo recorde/PR (10pt), post no feed (3pt) e meta atingida (50pt).' },
  { q: 'O que é o streak e o multiplicador?', a: 'Streak é o número de semanas seguidas em que você treinou. Com 3–8 semanas seus pontos dobram (2x); com 9+ semanas triplicam (3x). Se pular uma semana, o streak zera.' },
  { q: 'Como reporto uma dor para meu personal?', a: 'Durante a sessão ou pelo feed, toque em "Relatar Dor", selecione o exercício e descreva o que sentiu. Seu personal é notificado na hora.' },
  { q: 'Como envio uma foto ou vídeo da execução?', a: 'Toque no ícone de câmera durante a sessão ativa ou pelo feed. Grave ou fotografe e envie — aparece no feed e no histórico do exercício.' },
  { q: 'Como vejo minha evolução de cargas?', a: 'Acesse Evolução → aba "Carga", busque pelo nome do exercício. O gráfico mostra o peso levantado ao longo do tempo.' },
  { q: 'Como desbloquear badges (conquistas)?', a: 'As badges são automáticas: finalize sessões (1ª, 10ª, 25ª, 50ª, 100ª) ou mantenha streak (3, 8 e 12 semanas seguidas). Veja suas conquistas em Evolução → Conquistas.' },
  { q: 'Como ativo as notificações do app?', a: 'Quando o app perguntar "Deseja receber notificações?", toque em Permitir. Se não aparecer, acesse as configurações do seu navegador e permita notificações para o site.' },
  { q: 'Como falo com meu personal pelo app?', a: 'Toque no ícone de chat (balão flutuante). O chat é direto com seu personal: ele recebe uma notificação da sua mensagem e você é avisado quando ele responder. Para dor durante o treino, prefira o botão "Relatar Dor" — ele gera um alerta prioritário.' },
]

function HelpModal({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState<number | null>(null)

  return (
    <div className="fixed inset-0 z-50 flex flex-col" onClick={onClose}>
      <div className="flex-1" />
      <div
        className="bg-surface-elevated rounded-t-2xl shadow-lg max-h-[80vh] flex flex-col"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
          <div className="flex items-center gap-2">
            <HelpCircle size={16} className="text-accent-hover" />
            <h2 className="font-semibold text-sm">Ajuda</h2>
          </div>
          <button onClick={onClose} className="text-text-muted hover:text-text"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto flex-1 px-4 py-3 space-y-2">
          {FAQ_ALUNO.map((item, i) => (
            <div key={i} className="rounded-xl border border-border bg-surface overflow-hidden">
              <button
                onClick={() => setOpen(open === i ? null : i)}
                className="w-full flex items-start justify-between gap-3 px-3 py-3 text-left hover:bg-white/5 transition-colors"
              >
                <span className="text-xs font-medium text-text leading-snug">{item.q}</span>
                <ChevronDown size={14} className={`shrink-0 mt-0.5 text-text-muted transition-transform duration-200 ${open === i ? 'rotate-180' : ''}`} />
              </button>
              {open === i && (
                <div className="px-3 pb-3">
                  <p className="text-xs text-text-secondary leading-relaxed">{item.a}</p>
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="px-4 py-3 border-t border-border shrink-0">
          <a
            href="/ajuda-aluno.md"
            download="coachpilot-guia-aluno.md"
            className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-accent/15 hover:bg-accent/25 text-accent-hover text-xs font-medium transition-colors"
          >
            <Download size={14} />
            Baixar guia completo (.md) — para usar no ChatGPT
          </a>
          <p className="text-[10px] text-text-muted text-center mt-2">Baixe, abra o ChatGPT e arraste o arquivo junto com sua dúvida.</p>
        </div>
      </div>
    </div>
  )
}

class AlunoErrorBoundary extends React.Component<
  { children: React.ReactNode; onCrash: () => void },
  { hasError: boolean }
> {
  state = { hasError: false }
  static getDerivedStateFromError() { return { hasError: true } }
  componentDidCatch() { this.props.onCrash() }
  render() {
    if (this.state.hasError)
      return (
        <div className="min-h-screen flex items-center justify-center p-6 text-center text-text-secondary">
          <div className="space-y-2">
            <p className="font-semibold text-text">Acesso desativado</p>
            <p className="text-sm">Seu acesso foi desativado pelo seu personal. Entre em contato para reativar.</p>
          </div>
        </div>
      )
    return this.props.children
  }
}

export function AlunoApp() {
  const { session, loading: sessionLoading } = useAlunoSession()
  const qc = useQueryClient()
  const [disabled, setDisabled] = useState(false)
  const [profileConfirmed, setProfileConfirmed] = useState(false)
  const { requestAndSubscribe, permission, isSubscribed } = usePushNotification()
  const [tab, setTab] = useState<'hoje' | 'evolucao' | 'historico' | 'feed' | 'personal'>('hoje')
  const [highlightExId, setHighlightExId] = useState<string | undefined>(undefined)
  const [chatOpen, setChatOpen] = useState(false)
  const [showRanking, setShowRanking] = useState(false)
  const installPromptRef = useRef<Event & { prompt: () => Promise<void> } | null>(null)
  const [showPerfilModal, setShowPerfilModal] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent)
  const isAndroid = /Android/i.test(navigator.userAgent)
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches
  // No iPhone, "Adicionar à Tela de Início" só existe no Safari — Chrome iOS (CriOS) não instala.
  const isCriOS = /CriOS|FxiOS|EdgiOS/i.test(navigator.userAgent)
  const [linkCopiado, setLinkCopiado] = useState(false)
  async function copiarLinkApp() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setLinkCopiado(true)
      setTimeout(() => setLinkCopiado(false), 2500)
    } catch { /* clipboard indisponível — usuário copia manualmente */ }
  }
  const [iosHintDismissed, setIosHintDismissed] = useState(() => {
    try { return localStorage.getItem('ios_install_hint_dismissed') === '1' } catch { return false }
  })
  function dismissIosHint() {
    setIosHintDismissed(true)
    try { localStorage.setItem('ios_install_hint_dismissed', '1') } catch { /* ok */ }
  }
  // Botão para ativar notificações: iOS (exige gesto + app instalado) e Android como fallback
  const podeAtivarNotif =
    'Notification' in window && permission === 'default' && !isSubscribed && (!isIos || isStandalone)
  const [showIosModal, setShowIosModal] = useState(false)
  const [showAndroidModal, setShowAndroidModal] = useState(false)
  const me = useQuery({ queryKey: ['aluno-me'], queryFn: alunoApi.me, enabled: !!session, retry: false, staleTime: 0, refetchOnWindowFocus: true, refetchInterval: 30_000 })

  useEffect(() => {
    const handler = () => setDisabled(true)
    window.addEventListener('pt:aluno:403', handler)
    return () => window.removeEventListener('pt:aluno:403', handler)
  }, [])

  useEffect(() => {
    if (me.isSuccess) setProfileConfirmed(true)
  }, [me.isSuccess])

  useEffect(() => {
    // No iOS, requestPermission() só funciona via gesto do usuário (botão BellRing no header);
    // aqui rodamos só fora do iOS. Em aberturas futuras com permissão já concedida, o useEffect
    // de mount do próprio hook re-inscreve (rotação de chave VAPID) sem precisar de gesto.
    if (profileConfirmed && !isIos && 'Notification' in window && Notification.permission !== 'denied') {
      requestAndSubscribe().catch(() => {})
    }
  }, [profileConfirmed]) // eslint-disable-line react-hooks/exhaustive-deps

  // Atualização automática das notificações (contador + lista): no iOS standalone não há
  // pull-to-refresh e os timers do React Query congelam em segundo plano.
  useEffect(() => {
    const refreshNotif = () => {
      qc.invalidateQueries({ queryKey: ['aluno-notif-count'] })
      qc.invalidateQueries({ queryKey: ['aluno-notifs'] })
    }
    // Push chegou com o app aberto → o SW avisa via postMessage
    const onSwMessage = (e: MessageEvent) => {
      if ((e.data as { type?: string })?.type === 'push-received') refreshNotif()
    }
    // App voltou ao primeiro plano (reaberto)
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return
      refreshNotif()
      // Rede de segurança para a home: `Hoje` não desmonta enquanto o app fica aberto e
      // `refetchOnWindowFocus` está desligado, então sem isto ela envelhece em segundo plano.
      qc.invalidateQueries({ queryKey: ['aluno-hoje'] })
    }
    navigator.serviceWorker?.addEventListener('message', onSwMessage)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onSwMessage)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [qc])

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault()
      installPromptRef.current = e as Event & { prompt: () => Promise<void> }
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  function handleNotifNavigate(dest: 'evolucao' | 'historico' | 'feed', exId?: string) {
    setTab(dest)
    if (exId) setHighlightExId(exId)
  }

  if (sessionLoading) return <SplashScreen src="/novo-logo-slogan-vertical-semfundo.png" srcLight="/novo-logo-slogan-vertical-brancosemfundo.png" rounded={false} />
  if (!session) return (
    <Centered>
      <div className="space-y-2">
        <p className="font-semibold text-text">Acesso expirado</p>
        <p className="text-sm">Seu acesso expirou. Peça um novo link ao seu personal.</p>
      </div>
    </Centered>
  )
  if (disabled || me.isError) {
    const is403 = disabled || (me.error as { response?: { status?: number } })?.response?.status === 403
    return (
      <Centered>
        <div className="space-y-2">
          {is403 ? (
            <>
              <p className="font-semibold text-text">Acesso desativado</p>
              <p className="text-sm">Seu acesso foi desativado pelo seu personal. Entre em contato para reativar.</p>
            </>
          ) : (
            'Erro ao carregar seu perfil. Tente novamente mais tarde.'
          )}
        </div>
      </Centered>
    )
  }
  if (!profileConfirmed) return <SplashScreen src="/novo-logo-slogan-vertical-semfundo.png" srcLight="/novo-logo-slogan-vertical-brancosemfundo.png" rounded={false} />

  return (
    <AlunoErrorBoundary onCrash={() => setDisabled(true)}>
    <CronometroProvider>
    <div
      className="min-h-screen max-w-md mx-auto flex flex-col"
      style={{
        paddingTop: isStandalone && isAndroid ? 'max(env(safe-area-inset-top), 24px)' : 'env(safe-area-inset-top)',
        paddingBottom: 'calc(4.5rem + env(safe-area-inset-bottom))',
      }}
    >
      <header className="px-4 pt-4 pb-2 shrink-0 flex items-center gap-2">
        <button
          onClick={() => setShowPerfilModal(true)}
          className="rounded-full focus:outline-none focus:ring-2 focus:ring-accent shrink-0"
          aria-label="Editar meu perfil"
        >
          {me.data?.foto_url ? (
            <img src={me.data.foto_url} alt={me.data.nome ?? 'aluno'} className="w-8 h-8 rounded-full object-cover" />
          ) : (
            <div className="w-8 h-8 rounded-full bg-accent/15 flex items-center justify-center">
              <User size={16} className="text-accent-hover" />
            </div>
          )}
        </button>
        <div className="flex flex-col min-w-0 flex-1">
          <ExpandableText as="h1" text={`Olá, ${me.data?.nome ?? 'aluno'}`} className="font-display text-lg font-bold text-text leading-tight">Olá, {me.data?.nome ?? 'aluno'}</ExpandableText>
          <p className="text-xs text-text-muted capitalize leading-tight">
            {new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {!isStandalone && (
            <button
              onClick={async () => {
                if (isIos) { setShowIosModal(true); return }
                if (installPromptRef.current) {
                  await installPromptRef.current.prompt()
                  return
                }
                setShowAndroidModal(true)
              }}
              className="relative p-1 text-text-muted hover:text-energy transition-colors"
              aria-label="Instalar app"
              title="Instalar app no celular"
            >
              <Download size={18} />
              <span className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-energy animate-pulse" />
            </button>
          )}
          <button
            onClick={() => setHelpOpen(true)}
            className="relative p-1 text-text-muted hover:text-text transition-colors"
            aria-label="Ajuda"
          >
            <HelpCircle size={20} />
          </button>
          {podeAtivarNotif && (
            <button
              onClick={() => { requestAndSubscribe().catch(() => {}) }}
              className="relative p-1 text-text-muted hover:text-energy transition-colors"
              aria-label="Ativar notificações"
              title="Ativar notificações"
            >
              <BellRing size={20} />
              <span className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-energy animate-pulse" />
            </button>
          )}
          <NotifBell onNavigate={handleNotifNavigate} onOpenChat={() => setChatOpen(true)} onFinanceiro={() => setTab('personal')} />
        </div>
      </header>
      {isIos && !isStandalone && !iosHintDismissed && (
        <div className="mx-4 mb-2 flex items-center gap-2 rounded-lg bg-accent/10 border border-accent/30 px-3 py-2">
          <Download size={16} className="text-accent-hover shrink-0" />
          <button onClick={() => setShowIosModal(true)} className="text-xs text-text-secondary text-left flex-1">
            {isCriOS
              ? <>Instale o app na tela inicial — no iPhone, <strong className="text-text">abra no Safari</strong>. Toque para ver como.</>
              : <>Instale o app na sua tela inicial pelo Safari. <strong className="text-accent-hover">Ver como</strong></>}
          </button>
          <button onClick={dismissIosHint} aria-label="Dispensar" className="p-1 text-text-muted hover:text-text shrink-0"><X size={14} /></button>
        </div>
      )}
      <FichaSaudeBanner />
      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
      {tab === 'historico' ? (
        <main className="px-4 flex-1"><HistoricoTab /></main>
      ) : tab === 'feed' ? (
        <main className="px-4 flex-1 pt-2"><FeedGlobalTab /></main>
      ) : tab === 'evolucao' ? (
        <main className="px-4 flex-1"><Evolucao initialExRef={highlightExId} /></main>
      ) : tab === 'personal' ? (
        <main className="px-4 flex-1 pt-2"><SobrePersonalTab /></main>
      ) : (
        <main className="px-4 flex-1">
          {showRanking ? (
            <div className="space-y-3 pt-2">
              <div className="flex items-center gap-2">
                <button onClick={() => setShowRanking(false)} className="text-text-muted hover:text-text transition-colors">
                  <X size={18} />
                </button>
                <h2 className="font-semibold text-sm flex items-center gap-2"><Trophy size={16} className="text-energy" />Ranking</h2>
              </div>
              <RankingList />
            </div>
          ) : (
            <div className="space-y-3 pt-2">
              <RetroAlunoEntrada />
              <PontosWidget onVerRanking={() => setShowRanking(true)} />
              <StreakBanner />
              <Hoje onVerFeed={(exId) => handleNotifNavigate('evolucao', exId)} />
            </div>
          )}
        </main>
      )}

      {/* FAB — Chat */}
      <button
        onClick={() => setChatOpen(true)}
        className="fixed right-4 z-40 w-12 h-12 rounded-full bg-energy shadow-lg flex items-center justify-center text-black transition-transform hover:scale-105 active:scale-95"
        style={{ bottom: 'calc(5rem + env(safe-area-inset-bottom))' }}
        aria-label="Abrir chat"
      >
        <MessageCircle size={22} />
      </button>

      {/* Chat drawer */}
      {chatOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-surface" style={{
          paddingTop: isStandalone && isAndroid ? 'max(env(safe-area-inset-top), 24px)' : 'env(safe-area-inset-top)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}>
          <header className="shrink-0 h-14 flex items-center px-4 gap-3 border-b border-border bg-surface-elevated">
            <button onClick={() => setChatOpen(false)} className="text-text-secondary hover:text-text"><X size={20} /></button>
            <span className="text-sm font-medium text-text">Chat com o personal</span>
          </header>
          <ChatTab />
        </div>
      )}

      <AlunoPerfilModal
        isOpen={showPerfilModal}
        onClose={() => setShowPerfilModal(false)}
        nome={me.data?.nome}
        descricao={me.data?.descricao}
        foto_url={me.data?.foto_url}
      />

      <nav
        className="fixed bottom-0 inset-x-0 max-w-md mx-auto bg-surface-elevated/80 backdrop-blur-xl border-t border-border flex"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {([
          ['hoje', 'Treino', <Dumbbell size={18} />],
          ['evolucao', 'Evolução', <TrendingUp size={18} />],
          ['historico', 'Histórico', <History size={18} />],
          ['feed', 'Feed', <Newspaper size={18} />],
          ['personal', 'Personal', <UserCircle size={18} />],
        ] as const).map(
          ([k, label, icon]) => (
            <button key={k} onClick={() => { setTab(k as typeof tab); setShowRanking(false) }}
              className={`flex-1 py-3 flex flex-col items-center gap-1 text-xs transition-colors ${tab === k ? 'text-energy' : 'text-text-muted'}`}>
              {icon}{label}
            </button>
          ),
        )}
      </nav>
    </div>

    {showIosModal && (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm p-4">
        <div className="w-full max-w-sm rounded-2xl bg-surface-elevated border border-border p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-text">Instalar no iPhone</h3>
            <button onClick={() => setShowIosModal(false)} className="p-1 text-text-secondary hover:text-text">
              <X size={18} />
            </button>
          </div>
          <p className="text-xs bg-yellow-500/10 text-yellow-400 rounded-lg px-3 py-2">
            {isCriOS
              ? <>Você está no <strong>Chrome</strong>. No iPhone, instalar o app só funciona pelo <strong>Safari</strong>. Copie o link abaixo e abra no Safari.</>
              : <>Use o <strong>Safari</strong> — o Chrome no iPhone não instala apps.</>}
          </p>
          {isCriOS && (
            <button
              onClick={copiarLinkApp}
              className="w-full py-2 rounded-lg bg-accent/20 text-accent-hover text-sm font-medium hover:bg-accent/30 transition-colors"
            >
              {linkCopiado ? '✓ Link copiado — abra no Safari' : 'Copiar link do app'}
            </button>
          )}
          <ol className="space-y-4">
            <li className="flex gap-3 items-start">
              <span className="w-6 h-6 rounded-full bg-accent/20 text-accent text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">1</span>
              <span className="text-sm text-text-secondary">No <strong className="text-text">Safari</strong>, toque no botão <strong className="text-text">Compartilhar</strong> (ícone de quadrado com uma seta para cima) na barra inferior</span>
            </li>
            <li className="flex gap-3 items-start">
              <span className="w-6 h-6 rounded-full bg-accent/20 text-accent text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">2</span>
              <span className="text-sm text-text-secondary">Role a lista e toque em <strong className="text-text">"Adicionar à Tela de Início"</strong></span>
            </li>
            <li className="flex gap-3 items-start">
              <span className="w-6 h-6 rounded-full bg-accent/20 text-accent text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">3</span>
              <span className="text-sm text-text-secondary">Toque em <strong className="text-text">Adicionar</strong> para confirmar</span>
            </li>
          </ol>
          <button onClick={() => setShowIosModal(false)} className="w-full py-2.5 rounded-lg bg-accent/20 text-accent-hover text-sm font-medium hover:bg-accent/30 transition-colors">Entendi</button>
        </div>
      </div>
    )}

    {showAndroidModal && (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm p-4">
        <div className="w-full max-w-sm rounded-2xl bg-surface-elevated border border-border p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-text">Instalar no Android</h3>
            <button onClick={() => setShowAndroidModal(false)} className="p-1 text-text-secondary hover:text-text">
              <X size={18} />
            </button>
          </div>
          <ol className="space-y-4">
            <li className="flex gap-3 items-start">
              <span className="w-6 h-6 rounded-full bg-accent/20 text-accent text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">1</span>
              <span className="text-sm text-text-secondary">No Chrome, toque em <strong className="text-text">⋮</strong> (três pontos) no canto superior direito</span>
            </li>
            <li className="flex gap-3 items-start">
              <span className="w-6 h-6 rounded-full bg-accent/20 text-accent text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">2</span>
              <span className="text-sm text-text-secondary">Selecione <strong className="text-text">"Adicionar à tela inicial"</strong> ou <strong className="text-text">"Instalar app"</strong></span>
            </li>
            <li className="flex gap-3 items-start">
              <span className="w-6 h-6 rounded-full bg-accent/20 text-accent text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">3</span>
              <span className="text-sm text-text-secondary">Toque em <strong className="text-text">Adicionar</strong> para confirmar</span>
            </li>
          </ol>
          <button onClick={() => setShowAndroidModal(false)} className="w-full py-2.5 rounded-lg bg-accent/20 text-accent-hover text-sm font-medium hover:bg-accent/30 transition-colors">Entendi</button>
        </div>
      </div>
    )}

    </CronometroProvider>
    </AlunoErrorBoundary>
  )
}

function ChatTab() {
  const { messages, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } = useAlunoChat()
  const send = useSendAlunoChat()
  const { show } = useToast()
  return (
    <div className="flex-1 flex flex-col min-h-0">
      <ChatThread
        messages={messages ?? []}
        isLoading={isLoading}
        isSending={send.isPending}
        viewerRole="ALUNO"
        onLoadMore={() => fetchNextPage()}
        hasMore={hasNextPage}
        isLoadingMore={isFetchingNextPage}
      />
      <ChatInputBar
        onSend={(text) => send.mutate(text, { onSuccess: () => show('Enviado pro seu personal.', 'success') })}
        disabled={send.isPending}
      />
    </div>
  )
}

function SobrePersonalTab() {
  const { data: profile, isLoading } = useQuery({
    queryKey: ['aluno-personal-profile'],
    queryFn: alunoApi.personalProfile,
    staleTime: 300_000,
  })
  const { data: me } = useQuery({ queryKey: ['aluno-me'], queryFn: alunoApi.me })

  if (isLoading) return <div className="flex justify-center pt-8"><Spinner /></div>

  return (
    <div className="space-y-4 pb-4">
      <Card className="flex flex-col items-center gap-3 py-6">
        {profile?.foto_url ? (
          <img
            src={profile.foto_url}
            alt={profile.nome ?? 'Personal'}
            className="w-20 h-20 rounded-full object-cover border-2 border-energy"
          />
        ) : (
          <div className="w-20 h-20 rounded-full bg-accent/15 flex items-center justify-center">
            <User size={36} className="text-accent-hover" />
          </div>
        )}
        <div className="text-center">
          <p className="font-semibold text-text text-lg">{profile?.nome ?? '—'}</p>
          {profile?.descricao && <p className="text-sm text-text-secondary mt-0.5">{profile.descricao}</p>}
        </div>
        <SocialLinks
          instagramUrl={profile?.instagram_url}
          tiktokUrl={profile?.tiktok_url}
          youtubeUrl={profile?.youtube_url}
          linkedinUrl={profile?.linkedin_url}
          facebookUrl={profile?.facebook_url}
          xUrl={profile?.x_url}
          siteUrl={profile?.site_url}
        />
        {me?.nome && (
          <p className="text-xs text-text-muted">Seu personal trainer</p>
        )}
      </Card>

      {profile?.biografia && (
        <Card>
          <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide mb-2">Sobre mim</p>
          <RichTextContent html={profile.biografia} />
        </Card>
      )}
      {profile?.experiencia_profissional && (
        <Card>
          <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide mb-2">Experiência profissional</p>
          <RichTextContent html={profile.experiencia_profissional} />
        </Card>
      )}
      {profile?.formacao && (
        <Card>
          <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide mb-2">Formação</p>
          <RichTextContent html={profile.formacao} />
        </Card>
      )}
      {!profile?.biografia && !profile?.experiencia_profissional && !profile?.formacao && !isLoading && (
        <p className="text-sm text-text-muted text-center py-8">Seu personal ainda não preencheu o perfil completo.</p>
      )}
      <MensalidadeCard />
      <ConhecimentoTab />
    </div>
  )
}

function MensalidadeCard() {
  const { data, isLoading } = useQuery({
    queryKey: ['aluno-financeiro'],
    queryFn: alunoFinanceiroApi.listCobrancas,
    staleTime: 60_000,
  })
  const { data: mpData } = useQuery({
    queryKey: ['aluno-mp-configurado'],
    queryFn: alunoFinanceiroApi.getMpConfigurado,
    staleTime: 5 * 60_000,
  })
  const [pixCobranca, setPixCobranca] = useState<Cobranca | null>(null)

  const cobranças = data?.items ?? []
  const pendentes = cobranças.filter((c) => c.status === 'PENDENTE' || c.status === 'VENCIDA')
  const ultima = cobranças[0]
  const mpConfigurado = mpData?.configurado ?? false

  if (isLoading || !ultima) return null

  function fmtValor(v: number) {
    return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  }
  function fmtData(iso: string) {
    const [y, m, d] = iso.split('-')
    return `${d}/${m}/${y}`
  }

  const STATUS_STYLE: Record<string, string> = {
    PAGA: 'text-success',
    PENDENTE: 'text-warning',
    VENCIDA: 'text-danger',
  }

  return (
    <>
      <Card className="space-y-2">
        <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">Mensalidade</p>
        {pendentes.length > 0 && (
          <div className="rounded-xl bg-warning/10 px-3 py-2 text-sm space-y-2">
            <div>
              <p className={`font-semibold ${pendentes[0].status === 'VENCIDA' ? 'text-danger' : 'text-warning'}`}>
                {pendentes[0].status === 'VENCIDA' ? 'Mensalidade vencida' : 'Pagamento pendente'}
              </p>
              <p className="text-xs text-text-secondary mt-0.5">
                {fmtValor(pendentes[0].valor)} · vence em {fmtData(pendentes[0].vencimento)}
              </p>
            </div>
            {mpConfigurado ? (
              <button
                onClick={() => setPixCobranca(pendentes[0])}
                className="w-full text-center text-xs font-semibold text-accent bg-accent/10 hover:bg-accent/20 rounded-lg py-1.5 transition-colors"
              >
                Pagar via Pix
              </button>
            ) : (
              <p className="text-xs text-text-muted">Fale com seu personal para mais informações.</p>
            )}
          </div>
        )}
        <div className="divide-y divide-border">
          {cobranças.slice(0, 5).map((c) => (
            <div key={c.cobranca_id} className="flex items-center justify-between py-2">
              <div>
                <p className="text-sm text-text">{fmtValor(c.valor)}</p>
                <p className="text-xs text-text-muted">Vence: {fmtData(c.vencimento)}</p>
              </div>
              <span className={`text-xs font-medium ${STATUS_STYLE[c.status] ?? 'text-text-muted'}`}>
                {c.status === 'PAGA' ? 'Paga' : c.status === 'VENCIDA' ? 'Vencida' : 'Pendente'}
              </span>
            </div>
          ))}
        </div>
      </Card>
      {pixCobranca && (
        <PixModal cobranca={pixCobranca} onClose={() => setPixCobranca(null)} />
      )}
    </>
  )
}

function ConhecimentoTab() {
  const toast = useToast()
  const [downloading, setDownloading] = useState(false)
  const { data: arquivos } = useQuery({ queryKey: ['aluno-conhecimento'], queryFn: alunoApi.conhecimentoList, retry: false })

  if (!arquivos?.length) return null

  async function baixar() {
    setDownloading(true)
    try {
      const { download_url } = await alunoApi.conhecimentoDownload()
      window.location.href = download_url
    } catch {
      toast.show('Não foi possível baixar o material agora. Tente novamente.', 'error')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <Card className="space-y-2">
      <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">Base de conhecimento</p>
      <p className="text-sm text-text-secondary">
        Baixe todo o material que seu personal reuniu sobre treino e exercícios — vem com instruções
        pra você colar numa IA (ChatGPT etc.) e tirar dúvidas com base só nesses documentos.
      </p>
      <Button variant="outline" onClick={baixar} disabled={downloading} className="w-full">
        <span className="flex items-center justify-center gap-1.5">
          <Download size={16} /> {downloading ? 'Gerando…' : 'Baixar material (.zip)'}
        </span>
      </Button>
    </Card>
  )
}

/** Baixa a prévia do treino em PDF. Discreto de propósito: é opção de quem treina sem internet. */
function BaixarTreinoPdf({ treino, nome, exercicios }: {
  treino?: Treino
  nome: string
  exercicios: Exercicio[]
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const [gerando, setGerando] = useState(false)

  async function baixar() {
    setGerando(true)
    try {
      // O nome do personal é só enfeite do cabeçalho: se falhar, o PDF sai sem ele.
      const personal = await qc.fetchQuery({
        queryKey: ['aluno-personal-profile'], queryFn: alunoApi.personalProfile, staleTime: 300_000,
      }).catch(() => null)
      const baixou = await baixarTreinoPdf({
        nome, exercicios, blocos: treino?.blocos, observacoes: treino?.observacoes, personalNome: personal?.nome,
      })
      if (baixou) toast.show('Treino baixado em PDF.', 'success')
    } catch {
      toast.show('Não foi possível gerar o PDF. Confira sua internet e tente de novo.', 'error')
    } finally {
      setGerando(false)
    }
  }

  return (
    <button
      type="button"
      onClick={baixar}
      disabled={gerando}
      aria-label="Baixar treino em PDF"
      className="shrink-0 min-h-11 px-2 -mr-2 inline-flex items-center gap-1 text-xs font-medium text-text-secondary hover:text-text disabled:opacity-60 transition-colors"
    >
      {gerando ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} PDF
    </button>
  )
}

function Hoje({ onVerFeed }: { onVerFeed: (exId: string) => void }) {
  const qc = useQueryClient()
  const sessao = useQuery({ queryKey: ['aluno-sessao'], queryFn: alunoApi.sessao, retry: false })
  const hoje = useQuery({ queryKey: ['aluno-hoje'], queryFn: alunoApi.hoje, retry: false })
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [substitutosPreview, setSubstitutosPreview] = useState<ExercicioSubstituto[] | null>(null)
  const previewExs = useQuery({
    queryKey: ['aluno-treino-preview', previewId],
    queryFn: () => alunoApi.exercicios(previewId!),
    enabled: !!previewId,
  })
  const start = useMutation({
    mutationFn: (id: string) => alunoApi.start(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['aluno-sessao'] })
      qc.invalidateQueries({ queryKey: ['aluno-sessao-exs'] })
    },
  })

  if (sessao.isLoading) return <Spinner />
  if (sessao.data?.sessao_id) return <SessaoTreino sessao={sessao.data} onVerFeed={onVerFeed} />

  const agendados = hoje.data?.hoje ?? []
  const lista = agendados.length ? agendados : (hoje.data?.treinos ?? []).map((t) => ({ id: t.treino_id, nome: t.nome }))
  const ultimo = hoje.data?.ultimo
  const proximo = hoje.data?.proximo

  // O aluno não precisa seguir a ordem da rotação, então "Próximo" não responde "o que já fiz
  // essa semana?". `agendados` vem reprojetado (só id/nome) — o cruzamento pega `ultima_execucao`
  // do treino completo, que já vem no mesmo payload.
  const treinoPorId = new Map((hoje.data?.treinos ?? []).map((t) => [t.treino_id, t]))
  const feitoEm = (id: string) => feitoNaSemana(treinoPorId.get(id)?.ultima_execucao)
  const feitos = lista.filter((t) => feitoEm(t.id)).length
  // O backend já pula os feitos na semana, mas o recorte dele é o fuso do aluno e o daqui é o do
  // aparelho: repetir o passo com `feitoEm` garante que o selo nunca caia num treino marcado como
  // feito (e suma da tela) num domingo à noite de fuso diferente.
  const iRot = Math.max(0, lista.findIndex((t) => t.id === proximo?.treino_id))
  const proximoId = [...lista.slice(iRot), ...lista.slice(0, iRot)].find((t) => !feitoEm(t.id))?.id ?? null

  if (previewId) {
    const nomeTreino = lista.find((t) => t.id === previewId)?.nome ?? 'Treino'
    const exs = previewExs.data ?? []
    const blocosPreview = ((hoje.data?.treinos ?? []).find((t) => t.treino_id === previewId)?.blocos ?? [])
      .slice().sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
    const blocoDe = (bId?: string | null) => blocosPreview.find((b) => b.id === bId)
    // Reordena a lista plana pela ordem dos blocos (exercícios sem bloco vão para o fim)
    const exsOrdenados = blocosPreview.length
      ? [...exs].sort((a, b) => {
          const ba = blocosPreview.findIndex((bl) => bl.id === a.bloco_id)
          const bb = blocosPreview.findIndex((bl) => bl.id === b.bloco_id)
          return (ba === -1 ? 99 : ba) - (bb === -1 ? 99 : bb) || (a.ordem ?? 0) - (b.ordem ?? 0)
        })
      : exs
    // Blocos de descanso não têm exercícios: mapeia quais aparecem ANTES de cada bloco real
    // (mais os que vêm depois do último) para intercalá-los no preview orientado a exercícios.
    const descAntes = new Map<string, BlocoTreino[]>()
    let descTrailing: BlocoTreino[] = []
    {
      let pend: BlocoTreino[] = []
      for (const b of blocosPreview) {
        if (b.descanso) { pend.push(b); continue }
        if (pend.length) { descAntes.set(b.id, pend); pend = [] }
      }
      descTrailing = pend
    }
    const descansoDivider = (b: BlocoTreino) => (
      <div key={b.id} className="flex items-center gap-2 py-1">
        <span className="h-px flex-1 bg-border" />
        <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">
          <AlarmClock size={12} /> {formatoBlocoLabel(b) ?? 'Descanso'}
        </span>
        <span className="h-px flex-1 bg-border" />
      </div>
    )
    return (
      <div className="space-y-3 pb-2">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setPreviewId(null)}
            aria-label="Voltar para a lista de treinos"
            className="p-1 -ml-1 text-text-muted hover:text-text transition-colors"
          >
            <ArrowLeft size={20} />
          </button>
          <h2 className="font-display font-semibold flex-1 min-w-0 break-words">{nomeTreino}</h2>
          {exs.length > 0 && (
            <BaixarTreinoPdf
              treino={(hoje.data?.treinos ?? []).find((t) => t.treino_id === previewId)}
              nome={nomeTreino}
              exercicios={exs}
            />
          )}
        </div>

        {substitutosPreview && (
          <SubstitutosModal substitutos={substitutosPreview} onClose={() => setSubstitutosPreview(null)} />
        )}
        {previewExs.isLoading ? (
          <div className="flex justify-center py-6"><Spinner /></div>
        ) : (
          <div className="space-y-2">
            {exsOrdenados.map((ex, i) => {
              const bloco = blocoDe(ex.bloco_id)
              const primeiroDoBloco = !!bloco && (i === 0 || exsOrdenados[i - 1].bloco_id !== ex.bloco_id)
              const pontuavelPrev = !!bloco && bloco.formato !== 'LIVRE' && !bloco.aquecimento
              const sufixoPrev = sufixoPrescricaoBloco(bloco)
              return (
              <React.Fragment key={ex.exercicio_id}>
              {primeiroDoBloco && bloco && descAntes.get(bloco.id)?.map((d) => descansoDivider(d))}
              {primeiroDoBloco && bloco && (
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-sm font-display font-semibold">{bloco.nome}</span>
                  {formatoBlocoLabel(bloco) && (
                    <Badge tone={bloco.aquecimento ? 'neutral' : 'accent'}>{formatoBlocoLabel(bloco)}</Badge>
                  )}
                </div>
              )}
              <Card variant="elevated" className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <span className="text-xs font-medium text-text-muted mt-0.5 shrink-0">{i + 1}.</span>
                    <div className="min-w-0">
                      <p className="font-medium text-sm">
                        {ex.nome}
                        {ex.aquecimento && !bloco?.aquecimento && <span className="ml-1.5 text-[10px] text-warning align-middle">aquecimento</span>}
                      </p>
                      <p className="text-xs text-text-secondary mt-0.5">
                        {ex.series_prescritas?.length && (pontuavelPrev || sufixoPrev)
                          ? <>
                              {fmtPrescricaoBloco(ex.series_prescritas, ex.unidade_reps)}
                              {sufixoPrev && <span className="opacity-70"> {sufixoPrev}</span>}
                            </>
                          : ex.series_prescritas?.length
                            ? <SeriesPrescritasCompact items={ex.series_prescritas} tipoExercicio={normalizeTipoExercicio(ex.tipo_exercicio)} unidadeCarga={ex.unidade_carga} unidadeReps={ex.unidade_reps} />
                            : <>{fmtPrescricaoFlat(ex, { tipo: normalizeTipoExercicio(ex.tipo_exercicio), unidadeCarga: ex.unidade_carga, unidadeReps: ex.unidade_reps })}</>
                        }
                      </p>
                      {ex.observacoes && (
                        <p className="text-xs text-text-muted mt-1 leading-snug">{ex.observacoes}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {(ex.substitutos_efetivos?.length ?? 0) > 0 && (
                      <button
                        onClick={() => setSubstitutosPreview(ex.substitutos_efetivos!)}
                        className="text-text-muted hover:text-energy transition-colors"
                        title="Ver alternativas"
                      >
                        <Repeat size={16} />
                      </button>
                    )}
                    <a
                      href={videoUrlComFallback(ex.nome, ex.video_url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-text-muted hover:text-energy transition-colors"
                      title="Ver vídeo"
                    >
                      <Video size={16} />
                    </a>
                  </div>
                </div>
              </Card>
              </React.Fragment>
              )
            })}
            {descTrailing.map((d) => descansoDivider(d))}
          </div>
        )}

        {/* Flutua acima da navegação para estar à mão sem rolar o treino inteiro. `mr-16` reserva
            o espaço do FAB do chat, que fica na mesma linha (bottom 5rem, 48px). */}
        <div className="sticky z-30 mr-16" style={{ bottom: 'calc(5rem + env(safe-area-inset-bottom))' }}>
          <Button
            variant="energy"
            className="w-full h-12 text-base font-semibold shadow-lg"
            onClick={() => start.mutate(previewId)}
            disabled={start.isPending || previewExs.isLoading}
          >
            <span className="flex items-center justify-center gap-2">
              <Play size={18} fill="currentColor" />
              {start.isPending ? 'Iniciando…' : 'Iniciar Treino'}
            </span>
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* Só faz sentido quando a semana ainda está zerada ("voltando de uma pausa") — havendo
          treino feito, os checks da lista já dizem o que aconteceu, e melhor. */}
      {feitos === 0 && ultimo && (
        <p className="text-xs text-text-secondary">
          <span className="text-text-muted">Último treino:</span>{' '}
          <span className="font-medium text-text">{ultimo.treino_nome ?? '—'}</span>
          {ultimo.data && <span className="text-text-muted"> · {formatDiaCompleto(ultimo.data)}</span>}
        </p>
      )}

      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display font-semibold">{agendados.length ? 'Treino de hoje' : 'Escolha um treino'}</h2>
        {lista.length > 1 && (
          feitos === lista.length
            ? <Badge tone="success"><Check size={12} /> semana completa</Badge>
            : <span className="text-xs text-text-muted shrink-0">{feitos} de {lista.length} nesta semana</span>
        )}
      </div>
      {!lista.length ? (
        <EmptyState icon={<Dumbbell />} title="Nenhum treino cadastrado ainda" />
      ) : (
        lista.map((t, idx) => {
          const feito = feitoEm(t.id)
          return (
            <Card key={t.id} variant="elevated" className="flex items-center justify-between gap-2">
              <span className="font-medium min-w-0 truncate">
                <span className="text-text-muted">{idx + 1}. </span>
                {t.nome}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {feito
                  ? <Badge tone="success"><Check size={12} /> {labelDiaCurto(feito)}</Badge>
                  : t.id === proximoId && <Badge tone="neutral">próximo</Badge>}
                <Button variant="energy" onClick={() => setPreviewId(t.id)}>Ver treino</Button>
              </div>
            </Card>
          )
        })
      )}
    </div>
  )
}

function StreakBanner() {
  const { data: pontos } = useQuery({ queryKey: ['aluno-pontos'], queryFn: alunoApi.pontos })
  const streak = pontos?.streak_atual ?? 0
  const mult = pontos?.multiplicador_atual ?? 1.0

  if (streak === 0) return null
  return (
    <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-orange-500/10 border border-orange-500/20">
      <Flame size={16} className="text-orange-400 shrink-0" />
      <p className="text-sm text-text flex-1">
        <span className="font-semibold text-orange-400">{streak} {streak === 1 ? 'semana' : 'semanas'} seguidas!</span>
        {mult > 1.0 && <span className="text-text-secondary"> Multiplicador de pontos: <span className="font-bold text-energy">×{mult.toFixed(1)}</span></span>}
      </p>
    </div>
  )
}

function ConquistasTab() {
  const { data: badges, isLoading } = useQuery({
    queryKey: ['aluno-badges'],
    queryFn: alunoApi.badges,
  })

  if (isLoading) return <div className="flex justify-center py-6"><Spinner /></div>
  if (!badges?.length) return <p className="text-text-muted text-sm py-4 text-center">Ainda não há conquistas definidas.</p>

  const unlocked = badges.filter((b) => b.unlocked)
  const locked = badges.filter((b) => !b.unlocked)

  return (
    <div className="space-y-4">
      {unlocked.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-2">Desbloqueadas</p>
          <div className="grid grid-cols-3 gap-2">
            {unlocked.map((b) => (
              <div key={b.tipo} className="flex flex-col items-center gap-1 p-3 bg-surface-elevated rounded-xl border border-border/60">
                <span className="text-2xl">{b.emoji}</span>
                <p className="text-[11px] font-medium text-center leading-tight">{b.titulo}</p>
                <p className="text-[10px] text-text-muted text-center leading-tight">{b.descricao}</p>
                {b.unlocked_at && (
                  <p className="text-[9px] text-text-muted">{new Date(b.unlocked_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {locked.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-2">Bloqueadas</p>
          <div className="grid grid-cols-3 gap-2">
            {locked.map((b) => (
              <div key={b.tipo} className="flex flex-col items-center gap-1 p-3 bg-surface rounded-xl border border-border opacity-50">
                <span className="text-2xl grayscale">❓</span>
                <p className="text-[11px] text-text-muted text-center leading-tight">{b.categoria}</p>
              </div>
            ))}
          </div>
        </div>
      )}
      {unlocked.length === 0 && locked.length === 0 && (
        <p className="text-text-muted text-sm py-4 text-center">Complete treinos e mantenha sua sequência para desbloquear conquistas!</p>
      )}
    </div>
  )
}

function formatElapsed(secs: number) {
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  const s = secs % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

// Espelho de sessao_service.SESSAO_AVISO_S / SESSAO_LIMITE_S — mexeu num, mexa no outro.
// O backend avisa por push em 4h e finaliza sozinho em 6h; aqui é só o aviso na tela, para
// quem está com o app aberto não depender da notificação.
const SESSAO_AVISO_S = 4 * 3600
const SESSAO_LIMITE_S = 6 * 3600

function horaFechamentoAutomatico(inicioIso: string) {
  const fim = new Date(new Date(inicioIso).getTime() + SESSAO_LIMITE_S * 1000)
  return fim.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

function SessaoTreino({ sessao, onVerFeed }: { sessao: SessaoAtiva; onVerFeed: (exId: string) => void }) {
  const qc = useQueryClient()
  const confirm = useConfirm()
  const [elapsed, setElapsed] = useState(0)
  const crono = useCronometro()
  const abrirCrono = (seconds?: number, label?: string) => crono.abrir(seconds, label)
  const ses = useQuery({ queryKey: ['aluno-sessao-exs'], queryFn: alunoApi.sessaoExercicios, retry: false })
  const [finalizada, setFinalizada] = useState<SessaoFinalizada | null>(null)
  const [scoreModal, setScoreModal] = useState(false)
  // Confirmação de fim de treino: além do sim/não, coleta o comentário do aluno. Guarda os
  // scores de WOD já informados, porque o modal de score vem antes dele.
  const [finalizarModal, setFinalizarModal] = useState<
    { pendentes: string[]; scores: ScoreBlocoInput[] } | null
  >(null)
  const finish = useMutation({
    mutationFn: (payload?: FinishPayload) => alunoApi.finish(payload),
    // Mantém a sessão montada e abre a tela de check-in; só transiciona a UI quando o aluno
    // fecha o check-in — assim os destaques continuam visíveis no overlay. `aluno-hoje` já é
    // invalidada aqui para os dados chegarem enquanto o check-in está na tela.
    onSuccess: (data) => {
      setScoreModal(false)
      setFinalizarModal(null)
      limparRascunhoSessao()
      qc.invalidateQueries({ queryKey: ['aluno-hoje'] })
      setFinalizada(data)
    },
  })
  const fecharCheckin = () => {
    setFinalizada(null)
    qc.invalidateQueries({ queryKey: ['aluno-sessao'] })
    qc.invalidateQueries({ queryKey: ['aluno-sessao-exs'] })
    qc.invalidateQueries({ queryKey: ['aluno-sessoes'] })
    // Sem estas, a home volta mostrando o treino recém-feito como "próximo" e o streak parado
    // até um F5: `Hoje` nunca desmonta, então nada refetcha sozinho.
    qc.invalidateQueries({ queryKey: ['aluno-hoje'] })
    qc.invalidateQueries({ queryKey: ['aluno-pontos'] })
    qc.invalidateQueries({ queryKey: ['aluno-resumo'] })
    qc.invalidateQueries({ queryKey: ['aluno-historico-mes'] })
  }
  const cancel = useMutation({
    mutationFn: () => alunoApi.cancel(),
    onSuccess: () => {
      limparRascunhoSessao()
      qc.invalidateQueries({ queryKey: ['aluno-sessao'] })
      qc.invalidateQueries({ queryKey: ['aluno-sessao-exs'] })
    },
  })

  // Poda rascunho de uma sessão anterior (ex.: a que o scheduler fechou sozinho): `lerRascunho`
  // descarta tudo que não for desta sessão.
  useEffect(() => { lerRascunho(sessao.sessao_id) }, [sessao.sessao_id])

  useEffect(() => {
    const inicio = new Date(sessao.data_hora_inicio).getTime()
    const update = () => setElapsed(Math.max(0, Math.floor((Date.now() - inicio) / 1000)))
    update()
    const id = setInterval(update, 1000)
    return () => clearInterval(id)
  }, [sessao.data_hora_inicio])

  if (ses.isLoading || !ses.data) return <Spinner />
  const exs = ses.data.exercicios
  const exFeito = (e: ExSessao) => !!e.registrado?.length
  const feitos = exs.filter(exFeito).length
  const progresso = exs.length ? Math.round((feitos / exs.length) * 100) : 0
  const blocosPontuaveis = (ses.data.blocos ?? []).filter((b) => b.formato !== 'LIVRE' && !b.aquecimento)

  function abrirFinalizacao(scores: ScoreBlocoInput[]) {
    const blocosComScore = new Set(scores.map((s) => s.bloco_id))
    const pendentes = exs
      .filter((e) => !exFeito(e) && !(e.bloco_id && blocosComScore.has(e.bloco_id)))
      .map((e) => e.nome)
    setFinalizarModal({ pendentes, scores })
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="font-display font-semibold">{ses.data.treino_nome}</p>
        <div className="flex items-center gap-3">
          <button
            onClick={() => (crono.open ? crono.expandir() : abrirCrono(0))}
            aria-label="Abrir cronômetro"
            className="flex items-center text-text-secondary hover:text-energy transition-colors"
          >
            <AlarmClock size={18} />
          </button>
          <span className="flex items-center gap-1 text-sm font-mono text-energy">
            <Timer size={14} />{formatElapsed(elapsed)}
          </span>
        </div>
      </div>
      <div className="flex items-center justify-between text-xs text-text-muted">
        <span>{feitos}/{exs.length} exercícios feitos</span>
      </div>
      {elapsed >= SESSAO_AVISO_S && (
        <p className="rounded-lg border border-energy/40 bg-energy/10 px-3 py-2 text-xs text-text-secondary">
          Este treino está aberto há um tempão. Finalize para salvar — se você esquecer, ele é
          finalizado automaticamente às {horaFechamentoAutomatico(sessao.data_hora_inicio)} com o
          que já foi registrado.
        </p>
      )}
      <div className="h-2 rounded-full bg-surface-elevated border border-border overflow-hidden">
        <div
          className="h-full bg-energy transition-all duration-300"
          style={{ width: `${progresso}%` }}
          role="progressbar"
          aria-valuenow={progresso}
          aria-valuemin={0}
          aria-valuemax={100}
        />
      </div>
      <p className="text-xs text-text-muted">Toque em um exercício para registrar — você pode começar por onde quiser e editar depois.</p>
      {(() => {
        const blocos = (ses.data.blocos ?? []).slice().sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
        const blocoIds = new Set(blocos.map((b) => b.id))
        const semBloco = exs.filter((e) => !e.bloco_id || !blocoIds.has(e.bloco_id))
        const card = (ex: ExSessao, bloco?: BlocoTreino) => (
          <ExercicioCard key={ex.exercicio_id} ex={ex} bloco={bloco} sessaoId={sessao.sessao_id}
            onVerFeed={onVerFeed} onAbrirCronometro={abrirCrono} />
        )
        if (!blocos.length) return exs.map((e) => card(e))
        return (
          <>
            {blocos.map((b) => {
              // Bloco de descanso entre blocos: linha própria com cronômetro pré-carregado.
              if (b.descanso) {
                const s = b.params?.duracao_s
                return (
                  <div key={b.id} className="flex items-center gap-2 py-1">
                    <span className="h-px flex-1 bg-border" />
                    <button
                      onClick={() => s && abrirCrono(s, b.nome || 'Descanso')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-accent border border-accent/40 bg-accent/10 rounded-full px-3 py-1 active:scale-95 transition-transform"
                    >
                      <AlarmClock size={12} /> {formatoBlocoLabel(b) ?? 'Descanso'}
                    </button>
                    <span className="h-px flex-1 bg-border" />
                  </div>
                )
              }
              const doBloco = exs.filter((e) => e.bloco_id === b.id)
              if (!doBloco.length) return null
              const label = formatoBlocoLabel(b)
              const pontuavel = b.formato !== 'LIVRE' && !b.aquecimento
              // Descanso entre rounds do bloco (quando repete): pré-carrega o cronômetro.
              const descansoBlocoS = (b.params?.rounds && b.params.rounds > 1)
                ? b.params?.descanso_rounds_s
                : undefined
              return (
                <div key={b.id} className="space-y-3">
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-sm font-display font-semibold">{b.nome}</span>
                    {label && <Badge tone={b.aquecimento ? 'neutral' : 'accent'}>{label}</Badge>}
                    {descansoBlocoS && (
                      <button
                        onClick={() => abrirCrono(descansoBlocoS, b.nome)}
                        className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-accent border border-accent/40 bg-accent/10 rounded-lg px-2 py-1 active:scale-95 transition-transform"
                      >
                        <AlarmClock size={12} /> Descanso
                      </button>
                    )}
                    {pontuavel && (
                      <button
                        onClick={() => crono.abrirWod({
                          formato: b.formato as 'FOR_TIME' | 'AMRAP' | 'EMOM',
                          blocoId: b.id,
                          blocoNome: b.nome,
                          timeCapS: b.params?.time_cap_s,
                          duracaoS: b.params?.duracao_s,
                          intervaloS: b.params?.intervalo_s,
                          slots: doBloco.map((e) => e.nome),
                        })}
                        className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-energy border border-energy/40 bg-energy/10 rounded-lg px-2 py-1 active:scale-95 transition-transform"
                      >
                        <Timer size={12} /> Timer do WOD
                      </button>
                    )}
                  </div>
                  {doBloco.map((e) => card(e, b))}
                </div>
              )
            })}
            {semBloco.length > 0 && (
              <div className="space-y-3">
                <div className="pt-1"><span className="text-sm font-display font-semibold">Outros</span></div>
                {semBloco.map((e) => card(e))}
              </div>
            )}
          </>
        )
      })()}
      <Button
        variant="energy"
        className="w-full"
        disabled={finish.isPending}
        onClick={() => {
          if (blocosPontuaveis.length) setScoreModal(true)
          else abrirFinalizacao([])
        }}
      >
        {finish.isPending ? 'Finalizando…' : 'Finalizar treino'}
      </Button>
      {scoreModal && (
        <ScoreWodModal
          blocos={blocosPontuaveis}
          prefill={crono.wodResultado
            ?? (crono.wod?.formato === 'AMRAP' && crono.wodRounds > 0
              ? { blocoId: crono.wod.blocoId, rounds: crono.wodRounds }
              : undefined)}
          submitting={finish.isPending}
          onConfirm={(scores) => { setScoreModal(false); abrirFinalizacao(scores) }}
          onClose={() => setScoreModal(false)}
        />
      )}
      {finalizarModal && (
        <FinalizarTreinoModal
          pendentes={finalizarModal.pendentes}
          submitting={finish.isPending}
          onConfirm={(observacao) => finish.mutate({
            scores_blocos: finalizarModal.scores.length ? finalizarModal.scores : undefined,
            observacao,
          })}
          onClose={() => setFinalizarModal(null)}
        />
      )}
      <Button
        variant="outline" className="w-full" disabled={cancel.isPending}
        onClick={async () => {
          const ok = await confirm({
            title: 'Cancelar treino',
            message: 'Cancelar este treino? Nada do que você fez nessa sessão será registrado.',
            confirmLabel: 'Cancelar treino', cancelLabel: 'Voltar', tone: 'danger',
          })
          if (ok) cancel.mutate()
        }}
      >
        {cancel.isPending ? 'Cancelando…' : 'Cancelar treino'}
      </Button>
      {finalizada && <CheckinPosTreino sessao={finalizada} onClose={fecharCheckin} />}
    </div>
  )
}

const sanitizeCarga = (v: string) => {
  const neg = v.startsWith('-')
  let digits = v.replace(/[^\d.,]/g, '')
  // Permite no máximo um separador decimal (vírgula OU ponto). Evita valores malformados
  // tipo "10,5,5" ou "10.5." que quebram silenciosamente os cálculos de volume/PR.
  const firstSep = digits.search(/[.,]/)
  if (firstSep !== -1) {
    // mantém o primeiro separador e remove quaisquer outros
    digits = digits.slice(0, firstSep + 1) + digits.slice(firstSep + 1).replace(/[.,]/g, '')
  }
  return neg ? '-' + digits : digits
}

/** Normaliza a carga para ponto decimal antes de persistir (dado canônico no Dynamo). */
const normalizeCargaOut = (v?: string) => v?.replace(',', '.')

function formatPr(val: number, tipo?: string, unidade?: string): string {
  if (tipo === 'PERFORMANCE') return `${val} ${unidade ?? ''}`.trimEnd()
  return `${val} ${unidade ?? 'kg'}`
}

function RecursosModal({ recursos, onClose }: { recursos: PostGlobal[]; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title="Recursos educacionais" size="lg">
      <div className="space-y-4">
        {recursos.map((r) => (
          <div key={r.post_sk} className="space-y-2">
            <div className="text-sm text-text-primary leading-relaxed">{renderMarkdownLite(r.texto)}</div>
            {r.midias?.length > 0 && (
              <div className="grid grid-cols-3 gap-1">
                {r.midias.map((m, i) =>
                  m.tipo?.includes('video') ? (
                    <video key={i} src={m.url} controls className="col-span-3 rounded-xl w-full max-h-56 object-cover" />
                  ) : m.tipo?.includes('audio') ? (
                    <audio key={i} src={m.url} controls className="col-span-3 w-full rounded-xl" />
                  ) : (
                    <img key={i} src={m.url} alt="" className="rounded-xl w-full aspect-square object-cover" />
                  )
                )}
              </div>
            )}
            {recursos.length > 1 && <hr className="border-border" />}
          </div>
        ))}
      </div>
    </Modal>
  )
}

function SubstitutoOpcao({
  nome, series_prescritas, video_url, observacao, selecionado, interativo, onClick,
}: {
  nome: string
  series_prescritas?: SeriePrescrita[]
  video_url?: string
  observacao?: string
  selecionado: boolean
  interativo: boolean
  onClick?: () => void
}) {
  const conteudo = (
    <div className="space-y-1">
      <p className={`text-sm font-medium ${selecionado && interativo ? 'text-accent' : ''}`}>
        {nome}{selecionado && interativo ? ' ✓' : ''}
      </p>
      {series_prescritas?.length ? <div><SeriesPrescritasCompact items={series_prescritas} /></div> : null}
      <a href={videoUrlComFallback(nome, video_url)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="flex items-center gap-1 text-xs text-accent-hover hover:underline">
        <Video size={12} /> Ver vídeo de execução
      </a>
      {observacao && <p className="text-xs text-text-secondary whitespace-pre-wrap">{observacao}</p>}
    </div>
  )
  if (!interativo) return <div className="pb-3 border-b border-border last:border-0 last:pb-0">{conteudo}</div>
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full text-left p-2 rounded-lg border transition-colors ${selecionado ? 'border-accent bg-accent/5' : 'border-border hover:bg-surface-elevated'}`}
    >
      {conteudo}
    </button>
  )
}

function SubstitutosModal({
  substitutos, onClose, original, ativo, onEscolher,
}: {
  substitutos: ExercicioSubstituto[]
  onClose: () => void
  original?: { nome: string; series_prescritas?: SeriePrescrita[]; video_url?: string; observacao?: string }
  ativo?: string | null
  onEscolher?: (item: ExercicioSubstituto | null) => void
}) {
  const interativo = !!onEscolher
  return (
    <Modal open onClose={onClose} title={interativo ? 'Escolher exercício' : 'Alternativas para este exercício'} size="lg">
      <div className="space-y-2">
        {original && (
          <SubstitutoOpcao
            nome={original.nome}
            series_prescritas={original.series_prescritas}
            video_url={original.video_url}
            observacao={original.observacao}
            selecionado={!ativo}
            interativo={interativo}
            onClick={() => { onEscolher?.(null); onClose() }}
          />
        )}
        {substitutos.map((s) => (
          <SubstitutoOpcao
            key={s.nome}
            nome={s.nome}
            series_prescritas={s.series_prescritas}
            video_url={s.video_url}
            observacao={s.observacao}
            selecionado={ativo === s.nome}
            interativo={interativo}
            onClick={() => { onEscolher?.(s); onClose() }}
          />
        ))}
      </div>
    </Modal>
  )
}

function ExercicioCard({ ex, bloco, sessaoId, onVerFeed, onAbrirCronometro }: {
  ex: ExSessao
  /** Bloco a que o exercício pertence (formato/rounds mudam a exibição e o registro). */
  bloco?: BlocoTreino
  /** Escopo do rascunho local — troca a cada treino, então o próximo começa zerado. */
  sessaoId: string
  onVerFeed: (exId: string) => void
  onAbrirCronometro: (seconds?: number, label?: string) => void
}) {
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const [recursosOpen, setRecursosOpen] = useState(false)
  const [substitutosOpen, setSubstitutosOpen] = useState(false)
  const [pseOpen, setPseOpen] = useState(false)
  const [pr, setPr] = useState<number | null>(null)
  // Registrado nesta montagem: o que está na tela já é o do servidor, não um rascunho.
  const salvoRef = useRef(false)
  // Rascunho lido UMA vez, no mount: reload da PWA, troca de aba ou recolher/reabrir o card
  // deixavam de perder o que já tinha sido digitado. Nada disso vai para o servidor.
  const rascunhoInicial = useRef(lerRascunho(sessaoId)[ex.exercicio_id]).current
  const [variante, setVariante] = useState<ExercicioSubstituto | null>(() => {
    const salvo = rascunhoInicial?.variante
    if (salvo !== undefined) return ex.substitutos_efetivos?.find((s) => s.nome === salvo) ?? null
    return ex.substitutos_efetivos?.find((s) => s.nome === ex.substituto_executado) ?? null
  })
  const feito = !!ex.registrado?.length
  const temRecursos = (ex.recursos?.length ?? 0) > 0
  const temSubstitutos = (ex.substitutos_efetivos?.length ?? 0) > 0
  const nomeAtivo = variante?.nome ?? ex.nome
  const videoAtivo = videoUrlComFallback(nomeAtivo, variante?.video_url ?? ex.video_url)
  const obsAtiva = variante?.observacao ?? ex.observacoes
  const seriesAtivas = variante?.series_prescritas?.length ? variante.series_prescritas : ex.series_prescritas
  // Bloco pontuável (For Time/AMRAP/EMOM): o resultado oficial é o SCORE do bloco na
  // finalização — o card vira referência do movimento, com anotação opcional de carga.
  const pontuavel = !!bloco && bloco.formato !== 'LIVRE' && !bloco.aquecimento && !ex.aquecimento
  // Circuito livre com rounds (ex.: aquecimento "2 rounds"): 1 linha de registro por round.
  const circuitoRounds = !pontuavel && (bloco?.params?.rounds ?? 0) > 1 ? bloco!.params!.rounds! : undefined
  const sufixoBloco = sufixoPrescricaoBloco(bloco)

  const tipo = normalizeTipoExercicio(ex.tipo_exercicio)
  // As reps já nascem com o prescrito (o aluno só corrige o que fez diferente); a carga não,
  // porque é ela que define recorde e volume.
  const buildRows = (v: ExercicioSubstituto | null) => {
    const variantNome = v?.nome ?? null
    const registradoNome = ex.substituto_executado ?? null
    if (ex.registrado?.length && variantNome === registradoNome) {
      return ex.registrado.map((s) => ({ carga: s.carga ?? '', reps: s.reps != null ? String(s.reps) : '', repsHint: '', cargaHint: '', aquecimento: !!s.aquecimento }))
    }
    const prescritas = v?.series_prescritas?.length ? v.series_prescritas : ex.series_prescritas
    if (circuitoRounds) {
      // Circuito: a prescrição é POR ROUND — uma linha de registro por round (Rd 1, Rd 2…)
      const p = prescritas?.[0]
      return Array.from({ length: circuitoRounds }, () => ({
        carga: '', reps: repsSugeridas(p?.reps, tipo), repsHint: p?.reps ? String(p.reps) : '', cargaHint: p?.carga ? String(p.carga) : '', aquecimento: !!p?.aquecimento,
      }))
    }
    if (prescritas?.length) {
      return prescritas.flatMap((p) =>
        Array.from({ length: p.series }, () => ({ carga: '', reps: repsSugeridas(p.reps, tipo), repsHint: p.reps ? String(p.reps) : '', cargaHint: p.carga ? String(p.carga) : '', aquecimento: !!p.aquecimento }))
      )
    }
    return Array.from({ length: ex.series ?? 1 }, () => ({ carga: '', reps: repsSugeridas(ex.reps_prescritas, tipo), repsHint: ex.reps_prescritas ?? '', cargaHint: ex.carga_prescrita ?? '', aquecimento: false }))
  }
  // `base` = as linhas como foram montadas: reps pré-preenchidas não são algo que o aluno digitou,
  // então só conta como rascunho o que difere daqui.
  const [base, setBase] = useState(() => buildRows(variante))
  const [rows, setRows] = useState(() => rascunhoInicial?.rows ?? base)
  const remontarRows = (v: ExercicioSubstituto | null) => {
    const novas = buildRows(v)
    setBase(novas)
    setRows(novas)
  }
  const upd = (i: number, f: 'carga' | 'reps', v: string) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [f]: v } : r)))
  const removeRow = (i: number) => setRows((rs) => rs.filter((_, j) => j !== i))
  const { show } = useToast()

  function escolherVariante(item: ExercicioSubstituto | null) {
    setVariante(item)
    remontarRows(item)
    setPr(null)
    salvoRef.current = false
  }

  // 2ª medida em PERFORMANCE (spec CROSSFIT §3.6): personal preencheu unidade_carga →
  // aluno registra também esse campo (contextual: histórico/última vez; PR segue na métrica).
  const temSegundaMetrica = tipo === 'PERFORMANCE' && !!ex.unidade_carga
  const mostraCarga = tipo !== 'PERFORMANCE' || temSegundaMetrica
  const [cargaAnotada, setCargaAnotada] = useState(
    () => rascunhoInicial?.cargaAnotada ?? ex.registrado?.[0]?.carga ?? ''
  )

  // Persiste o que está em edição, mas só quando há algo digitado — senão o storage encheria
  // de linhas vazias de todo exercício do treino. Deixar de estar sujo apaga o rascunho.
  const sujo = rows.length !== base.length
    || rows.some((r, i) => r.carga !== base[i].carga || r.reps !== base[i].reps)
    || cargaAnotada.trim() !== (ex.registrado?.[0]?.carga ?? '')
  useEffect(() => {
    if (salvoRef.current) return
    if (sujo) {
      salvarRascunhoEx(sessaoId, ex.exercicio_id, {
        rows, cargaAnotada, variante: variante?.nome ?? null,
      })
    } else {
      limparRascunhoEx(sessaoId, ex.exercicio_id)
    }
  }, [sujo, rows, cargaAnotada, variante, sessaoId, ex.exercicio_id])

  /** Abrir/fechar o card. Reabrir só descarta o que está na tela quando não há rascunho a
   *  proteger — era o rebuild incondicional daqui que apagava o que o aluno tinha digitado. */
  function alternarAberto() {
    vibrar('toque')
    if (!open) {
      if (salvoRef.current || !sujo) {
        remontarRows(variante)
        setCargaAnotada(ex.registrado?.[0]?.carga ?? '')
        salvoRef.current = false
      }
      setPr(null)
    }
    setOpen((o) => !o)
  }

  const ultimaExec = useQuery({
    queryKey: ['aluno-hist-ex', ex.nome],
    queryFn: () => alunoApi.historicoExercicio(ex.nome),
    enabled: open && !pontuavel,
    staleTime: 10 * 60_000,
  })

  const prEx = useQuery({
    queryKey: ['aluno-pr-ex', ex.nome],
    queryFn: () => alunoApi.prExercicio(ex.nome),
    enabled: open && !pontuavel,
    staleTime: 10 * 60_000,
  })

  const save = useMutation({
    mutationFn: (pse?: number) => {
      if (pontuavel) {
        // Metcon: o resultado oficial é o score do bloco — aqui só a anotação de carga usada
        if (!cargaAnotada.trim()) throw new Error('Informe a carga que você usou.')
        return alunoApi.registrar(
          [{ carga: normalizeCargaOut(cargaAnotada) || undefined }],
          ex.exercicio_id, variante?.nome,
        )
      }
      if (rows.some((r) => parseReps(r.reps) == null)) {
        throw new Error(tipo === 'PERFORMANCE' ? 'Preencha a métrica de todas as séries.' : 'Preencha as repetições de todas as séries.')
      }
      const series = rows.map((r) => ({
        carga: mostraCarga ? (normalizeCargaOut(r.carga) || undefined) : undefined,
        reps: parseReps(r.reps)!,
        aquecimento: r.aquecimento || undefined,
      }))
      return alunoApi.registrar(series, ex.exercicio_id, variante?.nome, pse)
    },
    onError: (e: Error) => show(e.message, 'error'),
    onSuccess: (r) => {
      if (r.pr_novo) setPr(r.pr_novo)
      // Registrado: o servidor virou a verdade, o rascunho não tem mais o que proteger — e
      // reabrir o card volta a hidratar de `ex.registrado`.
      limparRascunhoEx(sessaoId, ex.exercicio_id)
      salvoRef.current = true
      qc.invalidateQueries({ queryKey: ['aluno-sessao-exs'] })
      qc.invalidateQueries({ queryKey: ['aluno-resumo'] })
      qc.invalidateQueries({ queryKey: ['aluno-pr-ex', ex.nome] })
      qc.invalidateQueries({ queryKey: ['aluno-hist-ex', ex.nome] })
      setPseOpen(false)
      setOpen(false)
    },
  })

  // Exercício de trabalho: pede PSE antes de registrar (força o aluno a informar o esforço).
  // Aquecimento e blocos pontuáveis (metcon/WOD) registram direto — sem PSE.
  function handleRegistrar() {
    if (pontuavel || ex.aquecimento) { save.mutate(undefined); return }
    if (rows.some((r) => parseReps(r.reps) == null)) {
      show(tipo === 'PERFORMANCE' ? 'Preencha a métrica de todas as séries.' : 'Preencha as repetições de todas as séries.', 'error')
      return
    }
    setPseOpen(true)
  }

  return (
    <Card variant="elevated">
      {recursosOpen && temRecursos && (
        <RecursosModal recursos={ex.recursos!} onClose={() => setRecursosOpen(false)} />
      )}
      {substitutosOpen && temSubstitutos && (
        <SubstitutosModal
          substitutos={ex.substitutos_efetivos!}
          original={{ nome: ex.nome, series_prescritas: ex.series_prescritas, video_url: ex.video_url, observacao: ex.observacoes }}
          ativo={variante?.nome ?? null}
          onEscolher={escolherVariante}
          onClose={() => setSubstitutosOpen(false)}
        />
      )}
      {pseOpen && (
        <PseModal
          exercicioNome={nomeAtivo}
          submitting={save.isPending}
          onConfirm={(pse) => save.mutate(pse)}
          onClose={() => setPseOpen(false)}
        />
      )}
      <div className="flex items-center gap-1">
        <button className="flex-1 flex items-center justify-between gap-2 text-left min-w-0 min-h-11"
          type="button"
          aria-expanded={open}
          onClick={alternarAberto}>
          <span className="min-w-0">
            {/* Nome inteiro, sem ExpandableText: ele captura o toque, e tocar no nome tem de abrir o registro. */}
            <span className={`font-medium block break-words ${ex.aquecimento ? 'text-text-secondary' : ''}`}>
              {nomeAtivo}
              {ex.aquecimento && <span className="ml-1.5 text-[10px] text-warning align-middle">aquecimento</span>}
              {variante && <span className="ml-1.5 text-[10px] text-accent align-middle">substituto</span>}
            </span>
            <span className="block mt-0.5">
              {seriesAtivas?.length && (pontuavel || sufixoBloco)
                ? <span className="text-xs text-text-muted">
                    {fmtPrescricaoBloco(seriesAtivas, ex.unidade_reps)}
                    {sufixoBloco && <span className="opacity-70"> {sufixoBloco}</span>}
                  </span>
                : seriesAtivas?.length
                  ? <SeriesPrescritasCompact items={seriesAtivas} tipoExercicio={normalizeTipoExercicio(ex.tipo_exercicio)} unidadeCarga={ex.unidade_carga} unidadeReps={ex.unidade_reps} />
                  : <span className="text-xs text-text-muted">{fmtPrescricaoFlat(ex, { tipo: normalizeTipoExercicio(ex.tipo_exercicio), unidadeCarga: ex.unidade_carga, unidadeReps: ex.unidade_reps })}</span>
              }
            </span>
          </span>
          {feito && <Check size={20} className="text-success shrink-0" />}
        </button>
        <button
          onClick={() => onAbrirCronometro(ex.intervalo_s, nomeAtivo)}
          aria-label="Cronômetro de descanso"
          className="shrink-0 text-accent hover:text-accent-hover transition-colors p-2"
        >
          <AlarmClock size={18} />
        </button>
        {temSubstitutos && (
          <button
            onClick={() => setSubstitutosOpen(true)}
            aria-label="Trocar exercício"
            className="shrink-0 text-accent hover:text-accent-hover transition-colors p-2"
          >
            <Repeat size={18} />
          </button>
        )}
        {temRecursos && (
          <button
            onClick={() => setRecursosOpen(true)}
            aria-label="Ver recursos educacionais"
            className="shrink-0 text-accent hover:text-accent-hover transition-colors p-2"
          >
            <Info size={18} />
          </button>
        )}
        <button
          onClick={() => onVerFeed(chaveExercicio(ex.nome))}
          aria-label="Ver feed do exercício"
          className="shrink-0 text-accent hover:text-accent-hover transition-colors p-2"
        >
          <MessageCircle size={18} />
        </button>
      </div>

      {(videoAtivo || obsAtiva) && (
        <div className="mt-2 space-y-1">
          {videoAtivo && (
            <a href={videoAtivo} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-accent-hover hover:underline">
              <Video size={12} /> Ver vídeo de execução
            </a>
          )}
          {obsAtiva && (
            <p className="text-xs text-text-secondary bg-white/5 rounded-lg px-2 py-1.5 whitespace-pre-wrap">{obsAtiva}</p>
          )}
        </div>
      )}

      {feito && !open && (
        <div className="flex flex-wrap gap-1.5 mt-1">
          {ex.registrado!.map((s, i) => {
            let label: string
            if (pontuavel) {
              label = s.carga ? `Carga usada: ${s.carga}` : '✓'
            } else if (tipo === 'PERFORMANCE') {
              const extra = s.carga ? ` · ${s.carga} ${ex.unidade_carga ?? ''}`.trimEnd() : ''
              label = `${s.reps ?? '-'} ${ex.unidade_reps ?? ''}`.trimEnd() + extra
            } else {
              const cargaLabel = s.carga ? ` · ${s.carga} ${ex.unidade_carga ?? 'kg'}` : ''
              label = `${s.reps ?? '-'} ${ex.unidade_reps ?? 'reps'}${cargaLabel}`
            }
            return (
              <span key={i} className="text-xs text-text-secondary bg-white/5 rounded-md px-2 py-0.5">
                {label}
              </span>
            )
          })}
        </div>
      )}

      {/* Abre/fecha o registro na largura toda do card — a setinha de 16px era difícil de acertar. */}
      <button
        type="button"
        aria-expanded={open}
        onClick={alternarAberto}
        className={`mt-3 w-full min-h-11 flex items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors ${
          open || feito
            ? 'border-border text-text-secondary hover:text-text'
            : 'border-energy/40 bg-energy/10 text-energy'
        }`}
      >
        {open ? 'Recolher'
          : feito ? 'Editar registro'
          : pontuavel ? 'Anotar carga'
          : !mostraCarga || tipo === 'PERFORMANCE' ? 'Registrar resultado'
          : 'Registrar reps e carga'}
        <ChevronDown size={20} className={`transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && pontuavel && (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-text-secondary bg-energy/10 border border-energy/30 rounded-lg px-2.5 py-2">
            Este movimento faz parte do WOD — o resultado (tempo/rounds) é registrado ao{' '}
            <b>finalizar o treino</b>. Se quiser, anote abaixo a carga que você usou.
          </p>
          <div className="relative">
            <Input
              inputMode="decimal"
              placeholder="Carga que usei (opcional) — ex.: 35"
              value={cargaAnotada}
              onChange={(e) => setCargaAnotada(sanitizeCarga(e.target.value))}
              className="pr-8"
            />
            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-text-muted pointer-events-none">
              {ex.unidade_carga ?? 'kg'}
            </span>
          </div>
          <Button variant="outline" className="w-full" onClick={() => save.mutate(undefined)} disabled={save.isPending || !cargaAnotada.trim()}>
            {save.isPending ? 'Salvando…' : 'Salvar anotação'}
          </Button>
          <PostComposer exercicioId={ex.exercicio_id} exercicioNome={nomeAtivo} viewerAtor="ALUNO" />
        </div>
      )}

      {open && !pontuavel && (
        <div className="mt-3 space-y-2">
          {/* F1 — última execução histórica como referência */}
          {ultimaExec.data?.[0] && (
            <div>
              <p className="text-xs text-text-muted mb-1">
                Última vez ({new Date(ultimaExec.data[0].data_hora).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })})
                {ultimaExec.data[0].pse != null && (
                  <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-energy/10 px-2 py-0.5 text-[11px] font-medium text-energy align-middle">
                    Esforço (PSE) {ultimaExec.data[0].pse}/10
                  </span>
                )}
              </p>
              <SerieChips
                series={ultimaExec.data[0].series_exec}
                tipo={tipo}
                unidadeCarga={ex.unidade_carga}
                unidadeReps={ex.unidade_reps}
              />
            </div>
          )}

          {/* Recorde pessoal (PR) — referência ao lado da última vez */}
          {prEx.data && prEx.data.carga != null && (
            <div className="flex items-center gap-1.5">
              <Trophy size={12} className="text-warning shrink-0" />
              <span className="text-xs text-text-muted">
                PR: <span className="font-medium text-text-secondary">
                  {formatPr(prEx.data.carga, tipo, tipo === 'PERFORMANCE' ? ex.unidade_reps : ex.unidade_carga)}
                </span>
                {prEx.data.data && ` (${new Date(prEx.data.data).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })})`}
                {/* Explica por que o número mudou — a correção é feita na aba Recordes. */}
                {prEx.data.editado_em && <span className="ml-1 text-accent-hover">· corrigido</span>}
              </span>
            </div>
          )}

          {!feito && base.some((r) => r.reps) && (
            <p className="text-xs text-text-muted">
              As repetições já vêm como seu personal prescreveu. Se fez diferente, é só corrigir.
            </p>
          )}
          {rows.map((r, i) => (
            <div key={i} className="flex gap-2 items-center">
              <span className="text-xs text-text-muted w-12">
                {circuitoRounds ? `Rd ${i + 1}` : `Sér ${i + 1}`}
                {r.aquecimento && <span className="block text-[9px] text-warning leading-none">aq.</span>}
              </span>
              {/* F3 — reps antes de carga */}
              <div className="relative flex-1">
                <Input
                  className="pr-12"
                  inputMode="decimal"
                  placeholder={r.repsHint || '0'}
                  value={r.reps}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => upd(i, 'reps', sanitizeReps(e.target.value))}
                />
                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-text-muted pointer-events-none">
                  {tipo === 'PERFORMANCE' ? (ex.unidade_reps || 'métrica') : (ex.unidade_reps ?? 'reps')}
                </span>
              </div>
              {mostraCarga && (
                <div className="relative flex-1">
                  <Input
                    className="pr-7"
                    inputMode="decimal"
                    placeholder={r.cargaHint || '0'}
                    value={r.carga}
                    onChange={(e) => upd(i, 'carga', sanitizeCarga(e.target.value))}
                  />
                  <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-text-muted pointer-events-none">
                    {ex.unidade_carga ?? 'kg'}
                  </span>
                </div>
              )}
              {rows.length > 1 && (
                <button type="button" onClick={() => removeRow(i)} aria-label="Remover série" className="text-text-muted hover:text-danger">
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          <button
            onClick={() => setRows([...rows, { carga: '', reps: '', repsHint: '', cargaHint: '', aquecimento: false }])}
            className="text-xs text-accent-hover"
          >
            + série
          </button>
          {pr != null && (
            <Badge tone="warning" className="text-xs">
              <Trophy size={12} /> Novo recorde: {formatPr(pr, tipo, tipo === 'PERFORMANCE' ? ex.unidade_reps : ex.unidade_carga)}!
            </Badge>
          )}
          <Button variant="energy" className="w-full" onClick={handleRegistrar} disabled={save.isPending}>
            {save.isPending ? 'Salvando…' : feito ? 'Atualizar' : 'Registrar'}
          </Button>

          <PostComposer exercicioId={ex.exercicio_id} exercicioNome={nomeAtivo} viewerAtor="ALUNO" />
        </div>
      )}
    </Card>
  )
}

function HistoricoTab() {
  const [view, setView] = useState<'mes' | 'lista'>('mes')
  const qc = useQueryClient()
  return (
    <div className="space-y-4 pb-4">
      <FeriasPanel
        queryKey={['aluno-ferias']}
        list={alunoFeriasApi.list}
        create={alunoFeriasApi.create}
        remove={alunoFeriasApi.remove}
        onChanged={() => qc.invalidateQueries({ queryKey: ['aluno-historico-mes'] })}
      />
      <div className="flex gap-1 p-1 rounded-xl bg-surface-elevated border border-border">
        {([['mes', 'Mês', <CalendarDays size={14} />], ['lista', 'Lista', <List size={14} />]] as const).map(([key, label, icon]) => (
          <button
            key={key}
            onClick={() => setView(key)}
            className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-sm font-medium transition-colors ${
              view === key ? 'bg-surface text-text shadow-[var(--shadow-card)]' : 'text-text-muted hover:text-text'
            }`}
          >
            {icon} {label}
          </button>
        ))}
      </div>
      {view === 'mes' ? (
        <CalendarioMes />
      ) : (
        <HistoricoLista
          useTimeline={useAlunoTimeline}
          renderDetalhe={(id) => <AlunoSessaoDetalheCard sessaoId={id} />}
          permitirCheckin
        />
      )}
    </div>
  )
}

type AbaEvolucao = 'carga' | 'volume' | 'recordes' | 'feed' | 'conquistas'

const ABA_EVOLUCAO: { key: AbaEvolucao; label: string; icon: React.ReactNode }[] = [
  { key: 'feed', label: 'Feed', icon: <MessageCircle size={13} /> },
  { key: 'carga', label: 'Carga', icon: <TrendingUp size={13} /> },
  { key: 'volume', label: 'Volume', icon: <BarChart3 size={13} /> },
  { key: 'recordes', label: 'Recordes', icon: <Trophy size={13} /> },
  { key: 'conquistas', label: 'Conquistas', icon: <Medal size={13} /> },
]

function Evolucao({ initialExRef }: { initialExRef?: string }) {
  const qc = useQueryClient()
  const { show } = useToast()
  const resumo = useQuery({ queryKey: ['aluno-resumo'], queryFn: alunoApi.resumo })
  const exs = useQuery({ queryKey: ['aluno-exs-historico'], queryFn: alunoApi.listExerciciosHistorico })
  const me = useQuery({ queryKey: ['aluno-me'], queryFn: alunoApi.me })
  const personal = useQuery({ queryKey: ['aluno-personal-profile'], queryFn: alunoApi.personalProfile, staleTime: 300_000 })
  const [exKey, setExKey] = useState('')
  const [aba, setAba] = useState<AbaEvolucao>('feed')
  const [salvandoPr, setSalvandoPr] = useState(false)

  /** Corrigir/apagar recorde não mexe nos REG, mas o `pr` da evolução passa a sair do item
   *  editado — daí invalidar também o gráfico. `aluno-pr-ex` é chaveado pelo NOME do exercício
   *  (e a mutação só conhece a chave canônica), então a invalidação vai por prefixo. */
  async function aplicarNoPr(acao: () => Promise<unknown>, erro: string) {
    setSalvandoPr(true)
    try {
      await acao()
      qc.invalidateQueries({ queryKey: ['aluno-resumo'] })
      qc.invalidateQueries({ queryKey: ['aluno-pr-ex'] })
      qc.invalidateQueries({ queryKey: ['aluno-evo'] })
    } catch {
      show(erro, 'error')
    } finally {
      setSalvandoPr(false)
    }
  }

  const exsOptions = useMemo(
    () => (exs.data ?? [])
      .map((e) => ({ value: e.chave, label: e.nome }))
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR')),
    [exs.data]
  )

  const appliedExRef = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!exs.data?.length) return
    if (initialExRef && appliedExRef.current !== initialExRef) {
      // Deep link: pode vir a chave (notifs novas) ou um exercicio_id legado — resolve
      // pelos dois; se o exercício sumiu, cai no primeiro da lista (nunca fica em branco).
      // Aplicado uma única vez por initialExRef para não sobrescrever a troca manual do select.
      appliedExRef.current = initialExRef
      const hit = exs.data.find((e) => e.chave === initialExRef)
        ?? exs.data.find((e) => e.exercicio_ids?.includes(initialExRef))
      setExKey(hit?.chave ?? exs.data[0].chave)
      setAba('feed')
      return
    }
    if (!exKey) setExKey(exs.data[0].chave)
  }, [exs.data, exKey, initialExRef])

  const evo = useQuery({ queryKey: ['aluno-evo', exKey], queryFn: () => alunoApi.evolucaoPorChave(exKey), enabled: !!exKey && aba === 'carga' })
  const feed = useQuery({ queryKey: ['aluno-feed', exKey], queryFn: () => alunoApi.feedPorChave(exKey), enabled: !!exKey && aba === 'feed' })

  const exSel = exs.data?.find((e) => e.chave === exKey)
  const tipoEvo = normalizeTipoExercicio(evo.data?.tipo ?? exSel?.tipo_exercicio)
  const unidadePerf = exSel?.unidade_reps || ''
  const isWod = !!exSel?.wod || exKey.startsWith('wod#')
  // WOD: score guardado como número ordenável — formatar por formato (mm:ss, rounds+reps, min)
  const fmtValor = (v: number) => isWod
    ? fmtScoreValor(exSel?.formato, v)
    : tipoEvo === 'PERFORMANCE' ? `${v} ${unidadePerf}`.trimEnd() : `${v} ${exSel?.unidade_carga ?? 'kg'}`

  const chartData = (evo.data?.serie ?? [])
    .filter((p) => (tipoEvo === 'PERFORMANCE' ? p.metrica_max != null : p.carga_max != null))
    .map((p) => ({
      data: new Date(p.data).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
      carga: tipoEvo === 'PERFORMANCE' ? p.metrica_max : p.carga_max,
      pse: p.pse ?? null,
    }))
  // PSE vira um segundo traço (eixo 0-10 à direita). WOD não pede PSE; exercício sem nenhuma
  // PSE registrada fica com o gráfico de sempre.
  const temPse = !isWod && chartData.some((p) => p.pse != null)

  const pontosIrm = tipoEvo === 'FORCA'
    ? (evo.data?.serie ?? [])
        .filter((p) => p.irm != null)
        .map((p) => ({
          data: new Date(p.data).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
          irm: p.irm as number,
        }))
    : []

  const semanas = useMemo(
    () => (resumo.data?.semanas ?? []).map((w) => ({ semana: w.semana.replace(/^\d+-/, ''), volume: w.volume })),
    [resumo.data]
  )

  const gruposNomes = useMemo(() => {
    if (resumo.data?.volume_por_grupo?.length)
      return resumo.data.volume_por_grupo.map((g) => g.grupo)
    const set = new Set<string>()
    for (const w of resumo.data?.semanas ?? [])
      Object.keys(w.grupos ?? {}).forEach((g) => set.add(g))
    return Array.from(set)
  }, [resumo.data])

  const semanasPorGrupo = useMemo(
    () =>
      (resumo.data?.semanas ?? []).map((w) => ({
        semana: w.semana.replace(/^\d+-/, ''),
        ...Object.fromEntries(gruposNomes.map((g) => [g, w.grupos?.[g] ?? 0])),
      })),
    [resumo.data, gruposNomes]
  )

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <StatCard label="Sessões" value={resumo.data?.total_sessoes ?? 0} tone="accent" />
        <StatCard label="Esta semana" value={resumo.data?.sessoes_semana ?? 0} tone="success" />
      </div>

      {/* Abas */}
      <div
        className="flex gap-1 border-b border-border overflow-x-auto"
        style={{ scrollbarWidth: 'none' } as React.CSSProperties}
      >
        {ABA_EVOLUCAO.map((a) => (
          <button
            key={a.key}
            onClick={() => setAba(a.key)}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium whitespace-nowrap rounded-t-lg border-b-2 transition-colors ${
              aba === a.key
                ? 'border-accent text-accent-hover bg-accent/5'
                : 'border-transparent text-text-muted hover:text-text'
            }`}
          >
            {a.icon} {a.label}
          </button>
        ))}
      </div>

      {/* Aba Carga */}
      {aba === 'carga' && (
        !exs.data?.length ? (
          <p className="text-text-muted text-sm">Sem exercícios ainda.</p>
        ) : (
          <>
            <SearchableSelect
              options={exsOptions}
              value={exKey}
              onChange={setExKey}
              placeholder="Buscar exercício…"
            />
            {!chartData.length ? (
              <p className="text-text-muted text-sm">
                {tipoEvo === 'PERFORMANCE' ? 'Sem registros ainda.' : 'Sem registros com carga ainda.'}
              </p>
            ) : (
              <>
                <Card variant="elevated">
                  <div className="flex justify-between mb-2">
                    <span className="text-sm text-text-secondary">
                      {isWod
                        ? `Score por execução${evo.data?.direcao === 'MENOR' ? ' · menor é melhor' : ''}`
                        : tipoEvo === 'PERFORMANCE'
                          ? `${unidadePerf || 'Métrica'} por sessão${evo.data?.direcao === 'MENOR' ? ' · menor é melhor' : ''}`
                          : 'Carga por sessão'}
                    </span>
                    <Badge tone="warning">
                      <Trophy size={12} />
                      {' '}
                      {evo.data?.pr?.carga != null ? fmtValor(evo.data.pr.carga) : '—'}
                    </Badge>
                  </div>
                  <ResponsiveContainer width="100%" height={200}>
                    <ComposedChart data={chartData} margin={{ top: 5, right: temPse ? 0 : 10, bottom: 5, left: -20 }}>
                      <defs>
                        <linearGradient id="alunoCargaGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--color-energy)" stopOpacity={0.4} />
                          <stop offset="100%" stopColor="var(--color-energy)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                      <XAxis dataKey="data" tick={axisTick} stroke="var(--color-border-strong)" />
                      <YAxis
                        yAxisId="carga"
                        tick={axisTick}
                        stroke="var(--color-border-strong)"
                      />
                      {temPse && (
                        <YAxis
                          yAxisId="pse"
                          orientation="right"
                          domain={[0, 10]}
                          ticks={[0, 5, 10]}
                          width={24}
                          tick={axisTick}
                          stroke="var(--color-border-strong)"
                        />
                      )}
                      <Tooltip
                        contentStyle={chartTip}
                        formatter={(v: number, _n: string, item: { dataKey?: string | number }) =>
                          item.dataKey === 'pse'
                            ? [`${v}/10`, 'PSE']
                            : [
                                fmtValor(v),
                                isWod ? 'Score' : tipoEvo === 'PERFORMANCE' ? (unidadePerf || 'Métrica') : (exSel?.unidade_carga ?? 'kg'),
                              ]}
                      />
                      <Area yAxisId="carga" type="monotone" dataKey="carga" stroke="var(--color-energy)" strokeWidth={2.5}
                        fill="url(#alunoCargaGradient)" dot={{ r: 3, fill: 'var(--color-energy)' }} />
                      {temPse && (
                        // Sessão sem PSE ("não sei dizer") fica sem ponto; a linha atravessa o vão.
                        <Line yAxisId="pse" type="monotone" dataKey="pse" stroke="var(--color-accent)" strokeWidth={2}
                          strokeDasharray="4 3" connectNulls dot={{ r: 2.5, fill: 'var(--color-accent)', strokeWidth: 0 }} />
                      )}
                    </ComposedChart>
                  </ResponsiveContainer>
                  {temPse && (
                    <LegendaGrafico
                      className="mt-2"
                      itens={[
                        { nome: tipoEvo === 'PERFORMANCE' ? (unidadePerf || 'Métrica') : 'Carga', cor: 'var(--color-energy)' },
                        { nome: 'Esforço (PSE 0-10)', cor: 'var(--color-accent)', tracejado: true },
                      ]}
                    />
                  )}
                </Card>
                {pontosIrm.length > 0 && (
                  <Card variant="elevated" className="mt-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm text-text-secondary flex items-center gap-1.5">
                        <Zap size={14} className="text-energy" /> IRM — Intensidade Relativa Média
                      </span>
                      <Badge tone="neutral">
                        último: {pontosIrm.at(-1)?.irm.toFixed(1)}%
                      </Badge>
                    </div>
                    <ResponsiveContainer width="100%" height={140}>
                      <AreaChart data={pontosIrm} margin={{ top: 5, right: 10, bottom: 5, left: -20 }}>
                        <defs>
                          <linearGradient id="alunoIrmGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--color-accent)" stopOpacity={0.4} />
                            <stop offset="100%" stopColor="var(--color-accent)" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                        <XAxis dataKey="data" tick={axisTick} stroke="var(--color-border-strong)" />
                        <YAxis
                          domain={['auto', 'auto']}
                          tick={axisTick}
                          stroke="var(--color-border-strong)"
                          tickFormatter={(v: number) => `${v}%`}
                          width={42}
                        />
                        <Tooltip
                          contentStyle={chartTip}
                          formatter={(v: number) => [`${v.toFixed(1)}%`, 'IRM']}
                        />
                        <Area type="monotone" dataKey="irm" stroke="var(--color-accent)" strokeWidth={2.5}
                          fill="url(#alunoIrmGradient)" dot={{ r: 3, fill: 'var(--color-accent)' }} name="IRM (%)" />
                      </AreaChart>
                    </ResponsiveContainer>
                    <p className="text-xs text-text-muted mt-2">
                      Intensidade média ponderada pelas repetições em relação ao 1RM.
                    </p>
                  </Card>
                )}
              </>
            )}
          </>
        )
      )}

      {/* Aba Volume */}
      {aba === 'volume' && (
        !semanas.length ? (
          <p className="text-text-muted text-sm">Sem dados de volume ainda.</p>
        ) : (
          <>
            <Card variant="elevated">
              <p className="text-sm text-text-secondary mb-3">Volume por semana (kg)</p>
              <ResponsiveContainer width="100%" height={180}>
                {/* Mesmo eixo do gráfico empilhado abaixo: o volume da semana passa de
                    5 dígitos e, sem width/formatter, "24000" era cortado pela margem. */}
                <BarChart data={semanas} margin={{ top: 5, right: 10, bottom: 5, left: -8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                  <XAxis dataKey="semana" tick={axisTick} stroke="var(--color-border-strong)" />
                  <YAxis tick={axisTick} stroke="var(--color-border-strong)" width={44} tickFormatter={fmtVolumeEixo} />
                  <Tooltip contentStyle={chartTip} />
                  <Bar dataKey="volume" fill="var(--color-accent)" radius={[6, 6, 0, 0]} name="Volume (kg)" />
                </BarChart>
              </ResponsiveContainer>
            </Card>
            {gruposNomes.length > 0 && (
              <Card variant="elevated">
                <p className="text-sm text-text-secondary mb-3">Volume por grupo muscular (kg)</p>
                <VolumeGruposChart data={semanasPorGrupo} grupos={gruposNomes} />
              </Card>
            )}
          </>
        )
      )}

      {/* Aba Recordes */}
      {aba === 'recordes' && (
        <RecordesList
          prs={resumo.data?.prs ?? []}
          exercicios={exs.data}
          salvando={salvandoPr}
          onSalvar={(chave, carga) =>
            aplicarNoPr(() => alunoApi.atualizarPr(chave, carga), 'Não foi possível corrigir o recorde.')}
          onExcluir={(chave) =>
            aplicarNoPr(() => alunoApi.excluirPr(chave), 'Não foi possível apagar o recorde.')}
        />
      )}

      {/* Aba Conquistas */}
      {aba === 'conquistas' && <ConquistasTab />}

      {/* Aba Feed */}
      {aba === 'feed' && (
        !exs.data?.length ? (
          <p className="text-text-muted text-sm">Sem exercícios ainda.</p>
        ) : (
          <div className="space-y-3">
            <SearchableSelect
              options={exsOptions}
              value={exKey}
              onChange={setExKey}
              placeholder="Buscar exercício…"
            />
            {!!exSel && (
              <PostComposer
                exercicioId={exSel.exercicio_id ?? undefined}
                exercicioNome={exSel.nome}
                viewerAtor="ALUNO"
              />
            )}
            <ExercicioFeedCard
              items={feed.data?.items ?? []}
              emptyText="Nenhuma postagem ainda. Use o botão acima para postar."
              viewerAtor="ALUNO"
              alunoNome={me.data?.nome}
              alunoFotoUrl={me.data?.foto_url}
              personalNome={personal.data?.nome}
              personalFotoUrl={personal.data?.foto_url}
              renderTreinoDoDia={(a) => <AlunoTreinoDoDiaModal {...a} destaqueChave={exKey} />}
              uploadMidia={async (file) => {
                const { upload_url, s3_key } = await alunoApi.midiaUploadUrl(file.name, file.type)
                await fetch(upload_url, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } })
                return { s3_key, tipo: file.type.startsWith('video') ? 'video_execucao' : 'foto_exercicio' }
              }}
              onAddComentario={async (relatoSk, texto, midias, postTipo) => {
                try {
                  if (relatoSk.startsWith('POST#')) {
                    await alunoApi.comentarPost({ post_sk: relatoSk, texto, midias, post_tipo: postTipo })
                  } else {
                    await alunoApi.comentarRelato({ relato_sk: relatoSk, texto, midias })
                  }
                  qc.invalidateQueries({ queryKey: ['aluno-feed', exKey] })
                } catch {
                  show('Não foi possível enviar o comentário.', 'error')
                }
              }}
            />
          </div>
        )
      )}
    </div>
  )
}
