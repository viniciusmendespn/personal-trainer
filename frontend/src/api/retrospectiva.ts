import { alunoClient } from './alunoClient'
import { api } from './client'

export interface RetroPersona {
  chave: string
  titulo: string
  emoji: string
  texto: string
}

export interface RetroAluno {
  ano: number
  nome: string | null
  personal_nome: string | null
  sessoes: number
  dias_treinados: number
  dias: string[]
  dias_por_mes: number[]
  tempo_total_segundos: number
  /** Estimativa (MET × peso × horas) — sempre exibir com "≈". */
  calorias_estimadas: number
  volume_total_kg: number
  prs_total: number
  pr_destaque: { exercicio: string | null; carga: number } | null
  maior_sequencia_dias: number
  maior_sequencia_semanas: number
  mes_favorito: number | null
  /** 0 = segunda … 6 = domingo */
  dia_semana_favorito: number | null
  periodo_favorito: 'MANHA_CEDO' | 'MANHA' | 'TARDE' | 'NOITE' | null
  grupo_favorito: string | null
  top_grupos: string[]
  evolucao_corporal: {
    avaliacoes: number
    peso_inicio?: number
    peso_fim?: number
    percentual_gordura_inicio?: number
    percentual_gordura_fim?: number
  } | null
  persona: RetroPersona
  disponivel: boolean
}

export interface RetroPersonal {
  ano: number
  nome: string | null
  sessoes: number
  dias_com_treino: number
  /** dia (YYYY-MM-DD) → sessões da carteira */
  dias: Record<string, number>
  sessoes_por_mes: number[]
  alunos_treinaram: number
  alunos_total: number
  alunos_novos: number
  top_alunos: { nome: string; dias: number }[]
  mes_favorito: number | null
  dia_semana_favorito: number | null
  dia_recorde: { data: string; sessoes: number } | null
  maior_sequencia_dias: number
  receita_total: number
  receita_por_mes: number[]
  persona: RetroPersona
  disponivel: boolean
}

export const retroApi = {
  aluno: () => alunoClient.get<RetroAluno>('/v1/aluno/retrospectiva').then((r) => r.data),
  personal: () => api.get<RetroPersonal>('/v1/retrospectiva').then((r) => r.data),
}

/** Janela da campanha: 15/12 até 31/01 (em janeiro a retrospectiva é a do ano anterior). */
export function retroNoAr(agora = new Date()): boolean {
  const m = agora.getMonth() + 1
  return (m === 12 && agora.getDate() >= 15) || m === 1
}

export function retroAno(agora = new Date()): number {
  return agora.getMonth() === 0 ? agora.getFullYear() - 1 : agora.getFullYear()
}
