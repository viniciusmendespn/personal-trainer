import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { MUSE_URL, instrucaoConectarMuse } from '../lib/muse'
import { Button, useToast } from './ui'

/** Copia a instrução de conexão e abre o Muse, para o personal colar na conversa. */
export function CopiarMuse({ url, className, variant }: {
  url: string
  className?: string
  variant?: 'ghost'
}) {
  const { show } = useToast()
  const [copiado, setCopiado] = useState(false)

  async function copiar() {
    // Copia antes de abrir: com a aba nova em foco o navegador recusa a área de transferência.
    try {
      await navigator.clipboard.writeText(instrucaoConectarMuse(url))
    } catch {
      show('Não deu para copiar. Em Configurações → Conexões, abra "Ver a instrução" e copie o texto.', 'error')
      return
    }
    setCopiado(true)
    show('Instrução copiada. Cole na conversa do Muse e envie.')
    window.open(MUSE_URL, '_blank', 'noopener')
  }

  return (
    <Button size="sm" variant={variant} className={className} onClick={copiar}>
      <span className="flex items-center justify-center gap-2">
        {copiado ? <Check size={14} /> : <Copy size={14} />}
        {copiado ? 'Copiado. Cole no Muse' : 'Copiar instrução e abrir o Muse'}
      </span>
    </Button>
  )
}
