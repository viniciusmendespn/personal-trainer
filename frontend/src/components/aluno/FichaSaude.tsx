import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardList, ChevronRight, Loader2 } from 'lucide-react'
import { alunoApi, type FichaSaude } from '../../api/alunoApp'
import { Button, Input, Modal } from '../ui'
import { PerguntaField } from '../anamnese/PerguntaField'

/** Ficha de saúde SOB DEMANDA: só aparece depois que o personal pede (o backend decide
 *  `pendente`). No primeiro acesso após cada pedido a ficha abre sozinha; depois fica só o
 *  aviso no topo até o aluno responder. */
export function FichaSaudeBanner() {
  const [aberta, setAberta] = useState(false)
  const { data } = useQuery({ queryKey: ['aluno-ficha'], queryFn: alunoApi.ficha, retry: false, staleTime: 5 * 60_000 })
  useEffect(() => {
    if (!data?.pendente || !data.solicitada_em) return
    const chave = `ficha-aberta-${data.solicitada_em}`
    try {
      if (localStorage.getItem(chave)) return
      localStorage.setItem(chave, '1')
    } catch { /* modo privado: só não abre sozinha */ return }
    setAberta(true)
  }, [data?.pendente, data?.solicitada_em])
  if (!data?.pendente) return null
  return (
    <>
      <button
        onClick={() => setAberta(true)}
        className="mx-4 mb-2 flex items-center gap-3 rounded-xl bg-energy/10 border border-energy/40 px-3 py-3 text-left"
      >
        <ClipboardList size={20} className="text-energy shrink-0" />
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold text-text">Seu personal pediu sua ficha de saúde</span>
          <span className="block text-xs text-text-secondary">Leva uns 3 minutos e é com ela que ele monta o seu treino.</span>
        </span>
        <ChevronRight size={18} className="text-text-muted shrink-0" />
      </button>
      {aberta && <FichaSaudeModal ficha={data} onClose={() => setAberta(false)} />}
    </>
  )
}

function FichaSaudeModal({ ficha, onClose }: { ficha: FichaSaude; onClose: () => void }) {
  const qc = useQueryClient()
  const [respostas, setRespostas] = useState<Record<string, unknown>>(ficha.respostas ?? {})
  const [email, setEmail] = useState('')
  const [nascimento, setNascimento] = useState('')
  const [erro, setErro] = useState('')

  const enviar = useMutation({
    mutationFn: () => alunoApi.responderFicha({
      respostas,
      email: email || undefined,
      data_nascimento: nascimento || undefined,
    }),
    onSuccess: () => {
      qc.setQueryData<FichaSaude>(['aluno-ficha'], (old) => (old ? { ...old, pendente: false, respostas } : old))
      onClose()
    },
    onError: (e: unknown) => {
      const detail = (e as { response?: { data?: { detail?: { faltando?: string[] } } } }).response?.data?.detail
      setErro(detail?.faltando?.length
        ? `Faltou responder: ${detail.faltando.join(' · ')}`
        : 'Não foi possível enviar. Tente novamente.')
    },
  })

  function faltando(): string[] {
    return ficha.perguntas
      .filter((p) => p.required)
      .filter((p) => { const v = respostas[p.key]; return v === undefined || v === null || (typeof v === 'string' && !v.trim()) })
      .map((p) => p.label)
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setErro('')
    const f = faltando()
    if (f.length) { setErro(`Faltou responder: ${f.join(' · ')}`); return }
    enviar.mutate()
  }

  return (
    <Modal open onClose={onClose} title="Ficha de saúde">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-text-secondary">
          {ficha.mensagem_boas_vindas || 'Responda com calma — suas respostas vão só para o seu personal.'}
        </p>
        {ficha.pedir_email && (
          <Input label="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        )}
        {ficha.pedir_nascimento && (
          <Input label="Data de nascimento" type="date" value={nascimento} onChange={(e) => setNascimento(e.target.value)} />
        )}
        {ficha.perguntas.map((p) => (
          <PerguntaField
            key={p.key}
            pergunta={p}
            value={respostas[p.key] ?? ''}
            onChange={(v) => setRespostas((r) => ({ ...r, [p.key]: v }))}
          />
        ))}
        {erro && <p className="text-sm text-danger">{erro}</p>}
        <div className="flex gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>Depois</Button>
          <Button type="submit" variant="energy" className="flex-1" disabled={enviar.isPending}>
            {enviar.isPending ? <Loader2 size={16} className="animate-spin mx-auto" /> : 'Enviar ficha'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
