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
      {/* A faixa inteira abre a retrospectiva; só o ✕ fica de fora. */}
      <div className="relative flex items-center">
        <button onClick={abrir} aria-label="Ver minha retrospectiva"
          className="flex-1 min-w-0 flex items-center gap-3 pl-3 pr-1 py-2.5 text-left active:scale-[.99] transition-transform">
          <span className="retro-float text-xl shrink-0" aria-hidden>🎆</span>
          <span className="flex-1 min-w-0">
            <span className="block font-display font-semibold text-sm leading-tight">{titulo}</span>
            <span className="block text-xs text-white/70 leading-snug mt-0.5">{subtitulo}</span>
          </span>
          <ChevronRight size={18} className="shrink-0 text-white/70" aria-hidden />
        </button>
        <button onClick={fechar} aria-label="Dispensar" className="shrink-0 self-stretch px-2.5 text-white/50 hover:text-white">
          <X size={14} />
        </button>
      </div>
    </div>
  )
}
