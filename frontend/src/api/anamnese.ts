import { api } from './client'
import axios from 'axios'

export interface PerguntaAnamnese {
  key: string
  label: string
  type: 'TEXT' | 'NUMBER' | 'BOOL' | 'SELECT' | 'DATE'
  options?: string[]
  required: boolean
  placeholder?: string
}

export interface AnamneseTemplate {
  perguntas: PerguntaAnamnese[]
  mensagem_boas_vindas: string
  solicitar_email: boolean
  solicitar_nascimento: boolean
  solicitar_objetivo: boolean
  /** true = modelo pronto do CoachPilot; o personal ainda não salvou o próprio. */
  padrao?: boolean
}

export interface AnamneseResposta {
  respostas: Record<string, unknown>
  preenchido_em?: string
  preenchido_por: string
  atualizado_em?: string
  /** Último pedido de ficha feito pelo personal (a ficha só aparece no app depois dele). */
  ficha_solicitada_em?: string | null
}

const publicClient = axios.create({ baseURL: import.meta.env.VITE_API_URL })

export const anamneseApi = {
  getTemplate: () =>
    api.get<AnamneseTemplate>('/v1/anamnese/template').then((r) => r.data),
  getTemplatePadrao: () =>
    api.get<AnamneseTemplate>('/v1/anamnese/template/padrao').then((r) => r.data),
  saveTemplate: (body: AnamneseTemplate) =>
    api.put<AnamneseTemplate>('/v1/anamnese/template', body).then((r) => r.data),
  solicitarFicha: (alunoId: string) =>
    api.post<{ ficha_solicitada_em: string }>(`/v1/alunos/${alunoId}/ficha/solicitar`).then((r) => r.data),
  getAlunoAnamnese: (alunoId: string) =>
    api.get<AnamneseResposta | null>(`/v1/alunos/${alunoId}/anamnese`).then((r) => r.data),
  updateAlunoAnamnese: (alunoId: string, body: Partial<AnamneseResposta>) =>
    api.put<AnamneseResposta>(`/v1/alunos/${alunoId}/anamnese`, body).then((r) => r.data),
  getFormPublico: (token: string) =>
    publicClient.get<{ template: AnamneseTemplate; personal_nome: string; personal_foto_url?: string }>(
      '/v1/public/anamnese', { params: { token } }
    ).then((r) => r.data),
  cadastrar: (token: string, body: {
    nome: string; telefone: string; email?: string
    data_nascimento?: string; objetivos?: string[]; respostas?: Record<string, unknown>
  }) =>
    publicClient.post<{ magic_link: string; aluno_id: string }>(
      '/v1/public/anamnese', body, { params: { token } }
    ).then((r) => r.data),
}
