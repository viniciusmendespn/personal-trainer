import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, Sparkles, X } from 'lucide-react'
import { useMcpConexoes } from '../hooks/useMcpConexoes'
import { iasConectadas, textoConvite } from '../lib/iasConectadas'

const OCULTO_ATE_KEY = 'cp_inicio_ia_oculto_ate'
const DIAS_OCULTO = 7

function estaOculto(): boolean {
  try { return Number(localStorage.getItem(OCULTO_ATE_KEY) ?? 0) > Date.now() } catch { return false }
}

/**
 * Convite da Visão geral para conectar o ChatGPT e o Muse. Leva à aba Conexões e só
 * some de vez com os dois conectados; o X esconde por 7 dias neste navegador.
 */
export function ConectarIaInicio() {
  const { data } = useMcpConexoes()
  const [oculto, setOculto] = useState(estaOculto)

  if (oculto || !data) return null
  const ias = iasConectadas(data.items)
  if (ias.chatgpt && ias.muse) return null
  const { titulo, botao } = textoConvite(ias)

  function dispensar() {
    setOculto(true)
    try {
      localStorage.setItem(OCULTO_ATE_KEY, String(Date.now() + DIAS_OCULTO * 86_400_000))
    } catch { /* modo privado: só não lembra */ }
  }

  return (
    <div className="relative rounded-xl border border-accent/30 bg-gradient-to-br from-accent/20 to-accent/5 p-4 pr-12 flex flex-col sm:flex-row sm:items-center gap-4">
      <button
        onClick={dispensar}
        aria-label="Esconder este aviso por 7 dias"
        className="absolute top-0 right-0 w-11 h-11 flex items-center justify-center rounded-lg text-text-muted hover:text-text"
      >
        <X size={16} />
      </button>

      <div className="flex items-start gap-3 flex-1 min-w-0">
        <Sparkles size={20} className="text-accent-hover shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="font-display font-semibold text-text">{titulo}</p>
          <p className="text-sm text-text-secondary mt-1">
            Pergunte quem parou de treinar, quem relatou dor e qual treino está para vencer. A
            conexão é grátis nos dois planos.
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs">
            <Situacao nome="ChatGPT" conectado={ias.chatgpt} />
            <Situacao nome="Muse" conectado={ias.muse} />
          </div>
        </div>
      </div>

      <Link
        to="/config?tab=conexoes"
        className="shrink-0 min-h-11 px-4 inline-flex items-center justify-center gap-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-sm font-medium transition-colors"
      >
        {botao} <ArrowRight size={16} />
      </Link>
    </div>
  )
}

function Situacao({ nome, conectado }: { nome: string; conectado: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 ${conectado ? 'text-success' : 'text-text-muted'}`}>
      {conectado && <Check size={13} />}
      {nome}: {conectado ? 'conectado' : 'não conectado'}
    </span>
  )
}
