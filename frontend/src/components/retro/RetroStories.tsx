import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Volume2, VolumeX, X } from 'lucide-react'
import { retroMusica } from './retroMusica'
import './retro.css'

export interface RetroSlide {
  key: string
  /** ms até avançar sozinho; o último slide nunca avança. */
  duracao?: number
  confete?: boolean
  render: () => ReactNode
}

const DURACAO_PADRAO = 6500

export const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
/** índice 0 = segunda (igual ao backend). */
export const DIAS_SEMANA = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo']

export const fmtInt = (n: number) => Math.round(n).toLocaleString('pt-BR')

/** Número que sobe de 0 até `valor` com easing. */
export function CountUp({ valor, duracao = 1400, decimais = 0, delay = 0 }: {
  valor: number; duracao?: number; decimais?: number; delay?: number
}) {
  const [v, setV] = useState(0)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setV(valor); return }
    let raf = 0
    let inicio = 0
    const t = setTimeout(() => {
      const passo = (ts: number) => {
        if (!inicio) inicio = ts
        const p = Math.min(1, (ts - inicio) / duracao)
        setV(valor * (1 - Math.pow(1 - p, 3)))
        if (p < 1) raf = requestAnimationFrame(passo)
      }
      raf = requestAnimationFrame(passo)
    }, delay)
    return () => { clearTimeout(t); cancelAnimationFrame(raf) }
  }, [valor, duracao, delay])
  return <>{v.toLocaleString('pt-BR', { minimumFractionDigits: decimais, maximumFractionDigits: decimais })}</>
}

/** Os 12 meses do ano, com os dias acendendo em sequência. `nivel(dia)` 0 = vazio, 1..4 = intensidade. */
export function Calendario12({ ano, nivel }: { ano: number; nivel: (dia: string) => number }) {
  const cores = ['rgb(255 255 255 / .07)', 'rgb(163 230 53 / .45)', 'rgb(163 230 53 / .7)', '#a3e635', '#d9f99d']
  let ordem = 0
  return (
    <div className="grid grid-cols-3 gap-x-4 gap-y-3 w-full max-w-sm">
      {MESES_CURTOS.map((nomeMes, m) => {
        const diasNoMes = new Date(ano, m + 1, 0).getDate()
        const offset = (new Date(ano, m, 1).getDay() + 6) % 7 // segunda primeiro
        return (
          <div key={m} className="retro-rise" style={{ animationDelay: `${m * 60}ms` }}>
            <p className="text-[10px] uppercase tracking-wider text-white/60 mb-1">{nomeMes}</p>
            <div className="grid grid-cols-7 gap-[2px]">
              {Array.from({ length: offset }).map((_, i) => <span key={`o${i}`} />)}
              {Array.from({ length: diasNoMes }).map((_, d) => {
                const dia = `${ano}-${String(m + 1).padStart(2, '0')}-${String(d + 1).padStart(2, '0')}`
                const n = nivel(dia)
                const delay = n ? 300 + (ordem++) * 12 : 0
                return (
                  <span key={d} className={`aspect-square rounded-[2px] ${n ? 'retro-pop' : ''}`}
                    style={{ background: cores[Math.min(n, 4)], animationDelay: n ? `${Math.min(delay, 2600)}ms` : undefined }} />
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Confete() {
  const pecas = useMemo(() => Array.from({ length: 36 }, (_, i) => ({
    left: Math.random() * 100,
    dx: `${(Math.random() - .5) * 30}vw`,
    dur: 2.4 + Math.random() * 2,
    delay: Math.random() * .8,
    cor: ['#a3e635', '#f97316', '#fbbf24', '#ffffff', '#818cf8'][i % 5],
  })), [])
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden>
      {pecas.map((p, i) => (
        <span key={i} className="retro-confetti" style={{
          left: `${p.left}%`, background: p.cor, animationDuration: `${p.dur}s`,
          animationDelay: `${p.delay}s`, ['--dx' as string]: p.dx,
        }} />
      ))}
    </div>
  )
}

/** Player de stories em tela cheia: toque à direita avança, à esquerda volta, segurar pausa. */
export function RetroStories({ slides, onClose }: { slides: RetroSlide[]; onClose: () => void }) {
  const [i, setI] = useState(0)
  const [pausado, setPausado] = useState(false)
  const [somLigado, setSomLigado] = useState(() => retroMusica.tocando && !retroMusica.mudo)
  const alternarSom = () => {
    if (retroMusica.tocando && !retroMusica.mudo) retroMusica.alternarMudo()
    else {
      if (retroMusica.mudo) retroMusica.alternarMudo()
      retroMusica.iniciar()
    }
    setSomLigado(retroMusica.tocando && !retroMusica.mudo)
  }
  // Parar no fechar (não no unmount): o StrictMode desmonta/remonta em dev e cortaria a música.
  const fechar = useCallback(() => { retroMusica.parar(); onClose() }, [onClose])
  const segurando = useRef<number | null>(null)
  const slide = slides[i]
  const ultimo = i === slides.length - 1
  const duracao = slide?.duracao ?? DURACAO_PADRAO

  const proximo = useCallback(() => setI((x) => Math.min(x + 1, slides.length - 1)), [slides.length])
  const anterior = useCallback(() => setI((x) => Math.max(x - 1, 0)), [])

  useEffect(() => {
    if (pausado || ultimo) return
    const t = setTimeout(proximo, duracao)
    return () => clearTimeout(t)
  }, [i, pausado, ultimo, duracao, proximo])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') fechar()
      if (e.key === 'ArrowRight') proximo()
      if (e.key === 'ArrowLeft') anterior()
    }
    window.addEventListener('keydown', onKey)
    // Saiu do app com os stories abertos: a música não pode seguir tocando em segundo plano.
    const onVis = () => { if (document.hidden) { retroMusica.parar(); setSomLigado(false) } }
    document.addEventListener('visibilitychange', onVis)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('visibilitychange', onVis)
      document.body.style.overflow = overflow
    }
  }, [fechar, proximo, anterior])

  const onDown = () => { segurando.current = window.setTimeout(() => setPausado(true), 220) }
  const onUp = (e: React.PointerEvent) => {
    const foiSegurado = pausado
    if (segurando.current) clearTimeout(segurando.current)
    segurando.current = null
    setPausado(false)
    if (foiSegurado) return
    // Toque em botão/link do slide não navega.
    if ((e.target as HTMLElement).closest('button, a, input, label')) return
    const x = e.clientX / window.innerWidth
    if (x < 0.3) anterior()
    else proximo()
  }

  if (!slide) return null
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black text-white flex justify-center select-none"
      role="dialog" aria-modal="true" aria-label="Retrospectiva">
      <div className="relative w-full max-w-md h-full overflow-hidden"
        style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <img src="/retro/fundo-retro.jpg" alt="" className="retro-bg absolute inset-0 w-full h-full object-cover opacity-90" />
        <div className="absolute inset-0 bg-black/25" />
        {slide.confete && <Confete key={`c${i}`} />}

        {/* barras de progresso */}
        <div className="absolute left-0 right-0 z-20 flex gap-1 px-3" style={{ top: 'calc(env(safe-area-inset-top) + 10px)' }}>
          {slides.map((s, k) => (
            <div key={s.key} className="h-[3px] flex-1 rounded-full bg-white/25 overflow-hidden">
              {k < i && <div className="h-full w-full bg-white" />}
              {k === i && (
                <div key={`p${i}`} className={ultimo ? 'h-full w-full bg-white' : 'retro-progress-fill h-full w-full bg-white'}
                  style={ultimo ? undefined : { animationDuration: `${duracao}ms`, animationPlayState: pausado ? 'paused' : 'running' }} />
              )}
            </div>
          ))}
        </div>
        <div className="absolute right-3 z-30 flex gap-1" style={{ top: 'calc(env(safe-area-inset-top) + 22px)' }}>
          <button onClick={alternarSom}
            aria-label={somLigado ? 'Desligar música' : 'Ligar música'} className="p-2 rounded-full bg-black/30 text-white/90">
            {somLigado ? <Volume2 size={20} /> : <VolumeX size={20} />}
          </button>
          <button onClick={fechar} aria-label="Fechar" className="p-2 rounded-full bg-black/30 text-white/90">
            <X size={20} />
          </button>
        </div>

        <div key={slide.key} className="relative z-10 h-full w-full flex flex-col items-center justify-center px-7 text-center"
          onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={() => setPausado(false)}>
          {slide.render()}
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** Blocos de texto prontos para os slides. */
export function Kicker({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  return <p className="retro-rise text-sm uppercase tracking-[.2em] text-white/70" style={{ animationDelay: `${delay}ms` }}>{children}</p>
}
export function Gigante({ children, delay = 150, cor = 'text-energy' }: { children: ReactNode; delay?: number; cor?: string }) {
  return (
    <p className={`retro-rise retro-glow font-display font-extrabold leading-none my-3 text-[88px] ${cor}`}
      style={{ animationDelay: `${delay}ms` }}>{children}</p>
  )
}
export function Titulo({ children, delay = 300 }: { children: ReactNode; delay?: number }) {
  return <p className="retro-rise font-display text-2xl font-bold leading-snug" style={{ animationDelay: `${delay}ms` }}>{children}</p>
}
export function Sub({ children, delay = 600 }: { children: ReactNode; delay?: number }) {
  return <p className="retro-rise text-base text-white/75 mt-3 leading-relaxed" style={{ animationDelay: `${delay}ms` }}>{children}</p>
}
export function Linha({ emoji, rotulo, valor, delay }: { emoji: string; rotulo: string; valor: ReactNode; delay: number }) {
  return (
    <div className="retro-rise flex items-center gap-3 w-full rounded-2xl bg-white/10 backdrop-blur px-4 py-3 text-left"
      style={{ animationDelay: `${delay}ms` }}>
      <span className="text-2xl">{emoji}</span>
      <div className="flex-1 min-w-0">
        <p className="text-xs uppercase tracking-wider text-white/60">{rotulo}</p>
        <p className="font-display text-lg font-bold leading-snug">{valor}</p>
      </div>
    </div>
  )
}

/** Ilustração neon do slide (fundo preto → `mix-blend-screen` some com o fundo dos stories). */
export function Ilustracao({ nome, tamanho = 'w-36 h-36' }: { nome: string; tamanho?: string }) {
  return (
    <div className="retro-pop mb-2" style={{ animationDelay: '50ms' }}>
      <img src={`/retro/${nome}.webp`} alt="" draggable={false}
        onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = 'none' }}
        className={`retro-float ${tamanho} object-contain mix-blend-screen pointer-events-none`} />
    </div>
  )
}

/** Baixa as ilustrações antes de abrir, para nenhum slide aparecer sem imagem. */
export function precarregarIlustracoes(nomes: string[]) {
  for (const n of nomes) { const i = new Image(); i.src = `/retro/${n}.webp` }
}
