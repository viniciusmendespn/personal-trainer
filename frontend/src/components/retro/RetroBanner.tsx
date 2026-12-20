import { useState } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { retroMusica } from './retroMusica'
import './retro.css'

/** Faixa discreta no topo da home que abre a retrospectiva. Some quando dispensada (por ano). */
export function RetroBanner({ ano, titulo, subtitulo, onAbrir }: {
  ano: number; titulo: string; subtitulo: string; onAbrir: () => void
}) {
  const chave = `retro-banner-${ano}-fechado`
  const [fechado, setFechado] = useState(() => {
    try { return localStorage.getItem(chave) === '1' } catch { return false }
  })
  if (fechado) return null
  const fechar = () => {
    try { localStorage.setItem(chave, '1') } catch { /* modo privado */ }
    setFechado(true)
  }
  // A música começa aqui, no toque: o iOS só libera áudio dentro do handler do gesto.
  const abrir = () => {
    retroMusica.iniciar()
    onAbrir()
  }
  return (
    <div className="retro-banner-shine retro-rise relative overflow-hidden rounded-xl border border-white/10 text-white"
      style={{ background: '#07060b url(/retro/banner-retro.webp) center / cover no-repeat' }}>
      <div className="relative flex items-center gap-3 pl-3 pr-1.5 py-2.5">
        <span className="retro-float text-xl shrink-0" aria-hidden>🎆</span>
        <button onClick={abrir} className="flex-1 min-w-0 text-left">
          <p className="font-display font-semibold text-sm leading-tight">{titulo}</p>
          <p className="text-xs text-white/70 leading-snug mt-0.5">{subtitulo}</p>
        </button>
        <button onClick={abrir}
          className="shrink-0 inline-flex items-center gap-0.5 rounded-full border border-white/20 bg-white/5 text-white/85 text-[11px] font-medium pl-2.5 pr-1.5 py-1 hover:bg-white/10 active:scale-95 transition">
          Ver <ChevronRight size={12} />
        </button>
        <button onClick={fechar} aria-label="Dispensar" className="shrink-0 p-1 text-white/50 hover:text-white">
          <X size={14} />
        </button>
      </div>
    </div>
  )
}
