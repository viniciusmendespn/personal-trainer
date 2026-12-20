import { useEffect, useState, type ReactElement } from 'react'
import { Download, Loader2, Share2 } from 'lucide-react'
import { useToast } from '../ui/Toast'

/** Gera o PNG do story (Satori, lazy) e oferece compartilhar/baixar, com prévia. */
export function RetroCompartilhar({ arquivo, titulo, montar }: {
  arquivo: string
  titulo: string
  /** recebe o fundo já como dataURL e devolve a árvore do Satori */
  montar: (fundo: string | null) => ReactElement
}) {
  const toast = useToast()
  const [gerando, setGerando] = useState(false)
  const [img, setImg] = useState<{ url: string; blob: Blob } | null>(null)

  useEffect(() => () => { if (img) URL.revokeObjectURL(img.url) }, [img])

  async function gerar() {
    setGerando(true)
    try {
      const { renderSatoriPng, toDataUrl } = await import('../../utils/storyImage')
      const fundo = await toDataUrl('/retro/fundo-retro.jpg')
      const blob = await renderSatoriPng(montar(fundo))
      setImg({ url: URL.createObjectURL(blob), blob })
    } catch (e) {
      console.warn('[retro] falhou', e)
      toast.show('Não consegui gerar a imagem. Tenta de novo.', 'error')
    } finally {
      setGerando(false)
    }
  }

  async function compartilhar() {
    if (!img) return
    const { shareBlob, downloadBlob } = await import('../../utils/shareStory')
    const r = await shareBlob(img.blob, arquivo, titulo)
    if (r === 'unsupported') downloadBlob(img.blob, arquivo)
  }

  async function baixar() {
    if (!img) return
    const { downloadBlob } = await import('../../utils/shareStory')
    downloadBlob(img.blob, arquivo)
  }

  if (img) {
    return (
      <div className="retro-rise flex flex-col items-center gap-3 w-full">
        <img src={img.url} alt="Prévia do story" className="h-[46vh] rounded-2xl shadow-2xl border border-white/15" />
        <div className="flex gap-2 w-full">
          <button onClick={compartilhar}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-energy text-black font-semibold py-3 active:scale-95 transition-transform">
            <Share2 size={18} /> Compartilhar
          </button>
          <button onClick={baixar} aria-label="Baixar imagem"
            className="inline-flex items-center justify-center rounded-full bg-white/15 px-4 active:scale-95 transition-transform">
            <Download size={18} />
          </button>
        </div>
      </div>
    )
  }
  return (
    <button onClick={gerar} disabled={gerando}
      className="retro-rise inline-flex items-center justify-center gap-2 rounded-full bg-energy text-black font-semibold px-6 py-3.5 shadow-[0_0_30px_-6px_rgb(163_230_53/.9)] active:scale-95 transition-transform disabled:opacity-70"
      style={{ animationDelay: '700ms' }}>
      {gerando ? <Loader2 size={18} className="animate-spin" /> : <Share2 size={18} />}
      {gerando ? 'Gerando sua imagem…' : 'Gerar imagem para o story'}
    </button>
  )
}
