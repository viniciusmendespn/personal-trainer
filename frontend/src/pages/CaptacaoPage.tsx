import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { UserPlus, MessageCircle, UserCheck, X, Tag, Send, RotateCcw } from 'lucide-react'
import { useLeads, useSetLeadStatus, useConverterLead } from '../hooks/useLeads'
import type { Lead, LeadStatus } from '../api/leads'
import { personalApi } from '../api/personal'
import { alunosApi } from '../api/alunos'
import { anamneseApi } from '../api/anamnese'
import { Card, Spinner, Button, Badge, EmptyState, Modal, useToast, useConfirm } from '../components/ui'
import { LinkCaptacaoCard } from './PersonalProfilePage'
import { abrirWhatsApp, mensagemConviteApp } from '../utils/conviteAluno'

const STATUS_LABEL: Record<LeadStatus, string> = {
  NOVO: 'Novo',
  EM_CONTATO: 'Em contato',
  CONVERTIDO: 'Convertido',
  PERDIDO: 'Perdido',
}
const STATUS_TONE: Record<LeadStatus, 'success' | 'warning' | 'info' | 'neutral'> = {
  NOVO: 'warning',
  EM_CONTATO: 'info',
  CONVERTIDO: 'success',
  PERDIDO: 'neutral',
}
const ABAS: LeadStatus[] = ['NOVO', 'EM_CONTATO', 'CONVERTIDO', 'PERDIDO']

// O funil inteiro, numa linha: cada etapa pede só o que ainda não se sabe.
const ETAPAS = [
  { n: 1, titulo: 'Contato', texto: 'Pessoa deixa nome e WhatsApp no seu link' },
  { n: 2, titulo: 'Conversa', texto: 'Você chama no WhatsApp e fecha o plano' },
  { n: 3, titulo: 'Converter', texto: 'Vira aluno com os dados do contato' },
  { n: 4, titulo: 'Ficha', texto: 'Aluno abre o app e responde a ficha de saúde' },
]

interface Convertido { aluno_id: string; nome: string; telefone: string; ja_existia: boolean }

function tempoRelativo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.floor(min / 60)
  if (h < 24) return `há ${h}h`
  const d = Math.floor(h / 24)
  return `há ${d}d`
}

export function CaptacaoPage() {
  const [aba, setAba] = useState<LeadStatus>('NOVO')
  const { data, isLoading } = useLeads()
  const setStatus = useSetLeadStatus()
  const converter = useConverterLead()
  const { show } = useToast()
  const confirm = useConfirm()
  const navigate = useNavigate()
  const [convertido, setConvertido] = useState<Convertido | null>(null)
  const { data: profile } = useQuery({ queryKey: ['personal-profile'], queryFn: personalApi.getProfile })

  // Chamar no WhatsApp já é "entrar em contato": move o lead sozinho, sem clique extra.
  function falarNoWhatsApp(lead: Lead) {
    window.open(`https://wa.me/${lead.telefone}`, '_blank', 'noopener')
    if (lead.status === 'NOVO') setStatus.mutate({ ref: lead.ref, status: 'EM_CONTATO' })
  }

  const leads = data?.items ?? []
  const porStatus = data?.por_status ?? {}
  const porFonte = data?.por_fonte ?? {}
  const daAba = leads.filter((l) => l.status === aba)

  async function onConverter(lead: Lead) {
    const ok = await confirm({
      title: 'Converter em aluno',
      message: `Cadastrar "${lead.nome}" como aluno, com o nome, WhatsApp e objetivos já informados? Passa a contar no limite do seu plano.`,
      confirmLabel: 'Converter',
    })
    if (!ok) return
    try {
      const res = await converter.mutateAsync(lead.ref)
      if (res.aluno_id) setConvertido({ aluno_id: res.aluno_id, nome: lead.nome, telefone: lead.telefone, ja_existia: res.ja_existia })
    } catch (e: unknown) {
      const err = e as { response?: { data?: { detail?: { message?: string } | string } } }
      const detail = err.response?.data?.detail
      const msg = typeof detail === 'string' ? detail : detail?.message
      show(msg || 'Não foi possível converter o lead.', 'error')
    }
  }

  return (
    <div className="max-w-3xl mx-auto">
      <div className="flex items-center gap-2 mb-1">
        <UserPlus size={20} className="text-accent-hover" />
        <h2 className="font-display text-xl font-semibold">Captação</h2>
      </div>
      <p className="text-sm text-text-secondary mb-4">
        Um link só para trazer aluno novo. A ficha de saúde vem depois da conversa, dentro do app —
        ninguém preenche nada duas vezes.
      </p>

      <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        {ETAPAS.map((e) => (
          <li key={e.n} className="rounded-xl border border-border bg-surface px-3 py-2">
            <p className="text-xs font-semibold text-text"><span className="text-energy">{e.n}.</span> {e.titulo}</p>
            <p className="text-[11px] text-text-secondary leading-snug mt-0.5">{e.texto}</p>
          </li>
        ))}
      </ol>

      <div className="mb-4"><LinkCaptacaoCard slug={profile?.slug} /></div>

      {/* Resumo por fonte */}
      {Object.keys(porFonte).length > 0 && (
        <Card className="mb-4">
          <p className="text-xs font-medium text-text-secondary mb-2 flex items-center gap-1.5">
            <Tag size={13} /> Leads por fonte
          </p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(porFonte).sort((a, b) => b[1] - a[1]).map(([fonte, n]) => (
              <Badge key={fonte} tone="accent">{fonte}: {n}</Badge>
            ))}
          </div>
        </Card>
      )}

      {/* Abas do funil */}
      <div className="flex gap-2 flex-wrap mb-3">
        {ABAS.map((s) => (
          <button
            key={s}
            onClick={() => setAba(s)}
            className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
              aba === s ? 'bg-accent text-white border-accent' : 'border-border text-text-secondary hover:border-accent-hover'
            }`}
          >
            {STATUS_LABEL[s]} {porStatus[s] ? `(${porStatus[s]})` : ''}
          </button>
        ))}
      </div>

      {isLoading ? (
        <Spinner />
      ) : daAba.length === 0 ? (
        <EmptyState icon={<UserPlus />} title="Nenhum lead aqui" description={`Sem leads em "${STATUS_LABEL[aba]}".`} />
      ) : (
        <div className="space-y-2">
          {daAba.map((lead) => (
            <Card key={lead.ref} variant="elevated">
              <div className="min-w-0">
                <p className="text-sm font-medium flex items-center gap-2 flex-wrap">
                  {lead.nome}
                  <Badge tone="accent">{lead.fonte}</Badge>
                  <Badge tone={STATUS_TONE[lead.status]}>{STATUS_LABEL[lead.status]}</Badge>
                </p>
                {lead.objetivos && lead.objetivos.length > 0 && (
                  <p className="text-xs text-text-secondary mt-0.5">Objetivo: {lead.objetivos.join(', ')}</p>
                )}
                {lead.mensagem && <p className="text-xs text-text-secondary mt-0.5 italic">"{lead.mensagem}"</p>}
                <p className="text-[11px] text-text-muted mt-0.5">{lead.telefone} · {tempoRelativo(lead.created_at)}</p>
              </div>
              {/* Todas as ações num lugar só, na ordem do funil: conversar → converter.
                  Mudar status à mão ficou só para o que o funil não faz sozinho
                  (o WhatsApp já move NOVO → EM_CONTATO; converter move para CONVERTIDO). */}
              <div className="flex items-center gap-2 mt-3 pt-3 border-t border-border flex-wrap">
                <Button variant="outline" size="sm" onClick={() => falarNoWhatsApp(lead)}>
                  <span className="flex items-center gap-1.5"><MessageCircle size={14} /> WhatsApp</span>
                </Button>
                {(lead.status === 'NOVO' || lead.status === 'EM_CONTATO') && (
                  <Button size="sm" disabled={converter.isPending} onClick={() => onConverter(lead)}>
                    <span className="flex items-center gap-1.5"><UserCheck size={14} /> Converter em aluno</span>
                  </Button>
                )}
                {(lead.status === 'NOVO' || lead.status === 'EM_CONTATO') && (
                  <Button variant="ghost" size="sm" className="ml-auto"
                    onClick={() => setStatus.mutate({ ref: lead.ref, status: 'PERDIDO' })}>
                    <span className="flex items-center gap-1"><X size={14} /> Perdido</span>
                  </Button>
                )}
                {lead.status === 'PERDIDO' && (
                  <Button variant="ghost" size="sm" className="ml-auto"
                    onClick={() => setStatus.mutate({ ref: lead.ref, status: 'EM_CONTATO' })}>
                    <span className="flex items-center gap-1"><RotateCcw size={14} /> Reabrir</span>
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {convertido && (
        <ProximoPassoModal
          convertido={convertido}
          onClose={() => setConvertido(null)}
          onAbrirAluno={() => navigate(`/alunos/${convertido.aluno_id}`)}
        />
      )}
    </div>
  )
}

/** Passo 4 do funil: logo depois de converter, mandar o app — a ficha de saúde está lá dentro. */
function ProximoPassoModal({ convertido, onClose, onAbrirAluno }: {
  convertido: Convertido
  onClose: () => void
  onAbrirAluno: () => void
}) {
  // Busca o link ao abrir o modal: window.open depois de um await vira popup bloqueado.
  const { data: link } = useQuery({
    queryKey: ['aluno-link', convertido.aluno_id],
    queryFn: () => alunosApi.gerarLink(convertido.aluno_id),
  })
  const { data: template } = useQuery({ queryKey: ['anamnese-template'], queryFn: anamneseApi.getTemplate })
  const temPerguntas = (template?.perguntas?.length ?? 0) > 0
  // Ficha sob demanda: só vai junto se o personal deixar marcado.
  const [pedirFicha, setPedirFicha] = useState(true)
  const comFicha = temPerguntas && pedirFicha

  return (
    <Modal open onClose={onClose} title={convertido.ja_existia ? 'Já estava cadastrado' : 'Cadastro criado!'}>
      <div className="space-y-4">
        <p className="text-sm text-text-secondary">
          {convertido.ja_existia
            ? `${convertido.nome} já estava entre seus alunos com esse WhatsApp — o lead foi marcado como convertido.`
            : `${convertido.nome} já está entre seus alunos, com os dados deixados no contato.`}
          {' '}Próximo passo: mandar o app.
          {comFicha && ' Ao abrir o app, a ficha de saúde aparece para responder — você recebe um aviso quando ela for enviada.'}
        </p>
        {temPerguntas && (
          <label className="flex items-center gap-2 text-sm text-text-secondary">
            <input type="checkbox" checked={pedirFicha} onChange={(e) => setPedirFicha(e.target.checked)} className="accent-energy" />
            Pedir a ficha de saúde junto
          </label>
        )}
        <Button
          variant="energy" className="w-full"
          disabled={!link?.link}
          onClick={() => {
            if (!link?.link) return
            abrirWhatsApp(convertido.telefone, mensagemConviteApp(convertido.nome, link.link, comFicha))
            if (comFicha) void anamneseApi.solicitarFicha(convertido.aluno_id).catch(() => undefined)
          }}
        >
          <span className="flex items-center justify-center gap-2"><Send size={16} /> Enviar app pelo WhatsApp</span>
        </Button>
        <Button variant="ghost" className="w-full" onClick={onAbrirAluno}>Abrir o aluno</Button>
      </div>
    </Modal>
  )
}
