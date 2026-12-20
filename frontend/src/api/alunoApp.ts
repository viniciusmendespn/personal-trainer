import { alunoClient } from './alunoClient'
import type { BlocoTreino, Exercicio, ExercicioSubstituto, Treino } from '../types'
import type { Evolucao, ExercicioEvolucao, PrCorrigido, PrItem, Resumo } from './evolucao'
import type { FeedItem, MidiaExercicio, Relato, SessaoDoDia } from './treinos'
import type { PerguntaAnamnese } from './anamnese'
import { prepareMediaForUpload, MEDIA_CACHE_CONTROL } from '../utils/media'

export interface SessaoAtiva {
  sessao_id: string
  treino_nome: string
  ex_atual?: { exercicio_id: string; nome: string; series?: number; reps_prescritas?: string; carga_prescrita?: string }
  ordem_atual: number
  total_ex: number
  data_hora_inicio: string
}

export interface SerieExec {
  carga?: string
  reps?: number
}

export interface AlunoNotificacao {
  ref: string
  notif_id: string
  tipo: string
  titulo: string
  mensagem: string
  lida: boolean
  data_hora: string
  ref_id?: string
  exercicio_id?: string
  /** Nome canônico do exercício — identidade estável p/ deep link (id muda a cada semana). */
  chave?: string
  exercicio_nome?: string
  relato_sk?: string
}

export type { ExercicioEvolucao, PrItem }

/** Exercício PRESCRITO (snapshot do treino no momento da sessão) — existe mesmo quando o
 * aluno não registrou nada (ex.: movimentos de um WOD, cujo resultado é o score do bloco). */
export interface ExercicioPrescritoSessao {
  exercicio_id: string
  nome?: string
  bloco_id?: string | null
  aquecimento?: boolean
  tipo_exercicio?: string
  unidade_reps?: string
  unidade_carga?: string
  series_prescritas?: Array<{ series: number; reps: string; carga?: string }>
}

export interface SessaoHistorico {
  sessao_id: string
  treino_id: string
  treino_nome: string
  status: string
  data_hora_inicio: string
  data_hora_fim?: string
  duracao_segundos?: number
  /** Sessão que o aluno esqueceu de finalizar e o sistema fechou sozinho 6h depois do início.
   *  Nesse caso `data_hora_fim` é a hora do último registro, não a do fechamento. */
  encerrada_automaticamente?: boolean
  /** Comentário curto que o aluno escreveu ao finalizar o treino. */
  observacao?: string
  total_ex: number
  /** Todos os exercícios prescritos no treino (independente de terem sido registrados). */
  exercicios?: ExercicioPrescritoSessao[]
  exercicios_exec?: Array<{
    exercicio_id: string
    exercicio_nome: string
    tipo_exercicio?: string   // 'FORCA' | 'PERFORMANCE' (+ legados na leitura)
    series_exec: Array<{ carga?: string; reps?: number; rpe?: number }>
    series_prescritas?: Array<{ series: number; reps: string; carga?: string }>
    series?: number
    reps_prescritas?: string
    carga_prescrita?: string
    midia?: Array<{ midia_id: string; tipo: string; url?: string; data_hora: string; ator?: 'ALUNO' | 'PERSONAL' }>
    relatos?: Relato[]
  }>
  /** True se a sessão já tem foto de check-in (só na listagem; evita presign na lista). */
  tem_checkin?: boolean
  scores_blocos?: ScoreBlocoOut[]
}

export interface SerieInput {
  carga?: string
  reps?: number
  rpe?: number
  aquecimento?: boolean   // série de aproximação — fora de PR/volume/pontos
  contexto?: boolean      // anotação dentro de bloco de WOD (carga usada) — fora de PR/volume/pontos
}

export interface NovoPR {
  exercicio_nome?: string
  carga: number
  tipo?: string   // 'FORCA' | 'PERFORMANCE' | 'WOD' (+ legados na leitura)
  unidade?: string | null
  formato?: string   // WOD: FOR_TIME | AMRAP | EMOM
  rx?: boolean       // WOD
}

/** Score de um bloco de WOD informado na finalização (espelho de ScoreBloco no backend). */
export interface ScoreBlocoInput {
  bloco_id: string
  formato: string                 // FOR_TIME | AMRAP | EMOM
  tempo_s?: number                // FOR_TIME
  cap_estourado?: boolean         // FOR_TIME
  reps_restantes?: number         // FOR_TIME capado
  rounds?: number                 // AMRAP
  reps_extras?: number            // AMRAP
  minutos_completos?: number      // EMOM
  rx: boolean                     // false = adaptado/scaled
}

/** Score enriquecido pelo backend (persistido na sessão histórica). */
export interface ScoreBlocoOut extends ScoreBlocoInput {
  bloco_nome?: string
  nome?: string                   // nome do WOD (chave de PR/evolução)
  chave?: string                  // "wod#..."
  score_valor?: number
  direcao?: 'MAIOR' | 'MENOR'
  unidade?: string
  pr_novo?: boolean
}

export interface FinishPayload {
  scores_blocos?: ScoreBlocoInput[]
  /** Comentário curto do aluno no fecho do treino (máx. 500) — vai para o histórico. */
  observacao?: string
}

/** Resposta de finalizar treino — destaques da sessão p/ a tela de check-in pós-treino. */
export interface SessaoFinalizada {
  sessao_id: string
  treino_nome?: string
  duracao_segundos?: number
  volume_total?: number
  total_series?: number
  novos_prs?: NovoPR[]
  scores_blocos?: ScoreBlocoOut[]
}

/** Uma sessão finalizada num dia do calendário (resumo leve). */
export interface DiaSessao {
  sessao_id: string
  treino_nome?: string
  duracao_segundos?: number
  volume_total?: number
  total_series?: number
  novos_prs?: NovoPR[]
  scores_blocos?: ScoreBlocoOut[] | null
  checkin_url?: string | null
  encerrada_automaticamente?: boolean | null
}

/** Resumo do mês para o calendário do histórico. */
export interface HistoricoMes {
  ano: number
  mes: number
  dias: Record<string, DiaSessao[]>
  dias_treinados: number
  volume_total: number
  prs_total: number
  streak_atual: number
  streak_maximo: number
  /** Dias ISO (YYYY-MM-DD) do mês cobertos por algum período de férias/ausência do aluno. */
  dias_ferias?: string[]
}

export interface ExSessao {
  exercicio_id: string
  nome: string
  bloco_id?: string | null
  aquecimento?: boolean
  tipo_exercicio?: string   // 'FORCA' | 'PERFORMANCE' (+ legados CARDIO/PESO_CORPORAL na leitura)
  unidade_carga?: string
  unidade_reps?: string
  series?: number
  reps_prescritas?: string
  carga_prescrita?: string
  series_prescritas?: Array<{ series: number; reps: string; carga?: string; aquecimento?: boolean }>
  intervalo_s?: number
  video_url?: string
  observacoes?: string
  registrado?: SerieInput[] | null
  recursos?: PostGlobal[]
  substitutos_efetivos?: ExercicioSubstituto[]
  substituto_executado?: string | null
}

export interface SessaoExercicios {
  sessao_id: string
  treino_nome: string
  blocos?: BlocoTreino[]
  exercicios: ExSessao[]
}

export interface UltimoTreino {
  treino_nome?: string
  data?: string
}

export interface ProximoTreino {
  treino_id: string
  nome?: string
}

export interface FichaSaude {
  pendente: boolean
  /** Quando o personal pediu a ficha (ela só aparece no app depois do pedido). */
  solicitada_em?: string | null
  mensagem_boas_vindas: string
  perguntas: PerguntaAnamnese[]
  respostas: Record<string, unknown>
  pedir_email: boolean
  pedir_nascimento: boolean
}

export const alunoApi = {
  // Ficha de saúde (anamnese) respondida no app — último passo do funil de captação.
  ficha: () => alunoClient.get<FichaSaude>('/v1/aluno/ficha').then((r) => r.data),
  responderFicha: (body: { respostas: Record<string, unknown>; email?: string; data_nascimento?: string }) =>
    alunoClient.put('/v1/aluno/ficha', body).then((r) => r.data),
  me: () => alunoClient.get<{ nome?: string; descricao?: string; foto_url?: string; foto_s3_key?: string }>('/v1/aluno/me').then((r) => r.data),
  updateMe: (body: { nome?: string; descricao?: string; foto_s3_key?: string }) =>
    alunoClient.put('/v1/aluno/me', body).then((r) => r.data),
  meAvatarUploadUrl: (filename: string, contentType: string) =>
    alunoClient.post<{ upload_url: string; s3_key: string }>('/v1/aluno/me/avatar/upload-url', {
      filename, content_type: contentType,
    }).then((r) => r.data),
  conhecimentoList: () =>
    alunoClient.get<{ filename: string }[]>('/v1/aluno/conhecimento').then((r) => r.data),
  conhecimentoDownload: () =>
    alunoClient.get<{ download_url: string }>('/v1/aluno/conhecimento/download').then((r) => r.data),
  personalProfile: () =>
    alunoClient.get<{
      personal_id?: string
      nome?: string
      descricao?: string
      biografia?: string
      experiencia_profissional?: string
      formacao?: string
      foto_url?: string
      instagram_url?: string
      tiktok_url?: string
      youtube_url?: string
      linkedin_url?: string
      facebook_url?: string
      x_url?: string
      site_url?: string
    }>('/v1/aluno/personal').then((r) => r.data),
  hoje: () =>
    alunoClient
      .get<{ hoje: { id: string; nome: string }[]; treinos: Treino[]; ultimo: UltimoTreino | null; proximo: ProximoTreino | null }>('/v1/aluno/hoje')
      .then((r) => r.data),
  exercicios: (treinoId: string) =>
    alunoClient.get<Exercicio[]>(`/v1/aluno/treinos/${treinoId}/exercicios`).then((r) => r.data),
  sessao: () => alunoClient.get<SessaoAtiva | null>('/v1/aluno/sessao').then((r) => r.data),
  sessaoExercicios: () => alunoClient.get<SessaoExercicios | null>('/v1/aluno/sessao/exercicios').then((r) => r.data),
  start: (treino_id: string) => alunoClient.post<SessaoAtiva>('/v1/aluno/sessao/start', { treino_id }).then((r) => r.data),
  advance: () => alunoClient.post('/v1/aluno/sessao/advance').then((r) => r.data),
  finish: (payload?: FinishPayload) =>
    alunoClient.post<SessaoFinalizada>('/v1/aluno/sessao/finish', payload ?? {}).then((r) => r.data),
  checkinSessao: (sessaoId: string, s3Key: string) =>
    alunoClient.post(`/v1/aluno/sessao/${sessaoId}/checkin`, { s3_key: s3Key }).then((r) => r.data),
  cancel: () => alunoClient.post('/v1/aluno/sessao/cancel').then((r) => r.data),
  registrar: (series: SerieInput[], exercicio_id?: string, substituto_nome?: string, pse?: number) =>
    alunoClient.post<{ pr_novo?: number }>('/v1/aluno/registros', { series, exercicio_id, substituto_nome, pse }).then((r) => r.data),
  resumo: () => alunoClient.get<Resumo>('/v1/aluno/resumo').then((r) => r.data),
  listExercicios: () => alunoClient.get<Exercicio[]>('/v1/aluno/exercicios').then((r) => r.data),
  /** Todos os exercícios já feitos (programa atual + histórico), em ordem alfabética. */
  listExerciciosHistorico: () =>
    alunoClient.get<ExercicioEvolucao[]>('/v1/aluno/exercicios', { params: { historico: 1 } }).then((r) => r.data),
  historicoExercicio: (exercicioNome: string) =>
    alunoClient.get<Array<{ data_hora: string; series_exec: SerieInput[]; pse?: number }>>('/v1/aluno/exercicios/historico', { params: { exercicio_nome: exercicioNome, limit: 1 } }).then((r) => r.data),
  prExercicio: (exercicioNome: string) =>
    alunoClient.get<PrCorrigido | null>('/v1/aluno/exercicios/pr', { params: { exercicio_nome: exercicioNome } }).then((r) => r.data),
  /** Corrige o valor de um recorde. Não conta como recorde novo (sem ponto/meta/badge). */
  atualizarPr: (chave: string, carga: number) =>
    alunoClient.put<PrCorrigido>('/v1/aluno/exercicios/pr', { chave, carga }).then((r) => r.data),
  excluirPr: (chave: string) =>
    alunoClient.delete('/v1/aluno/exercicios/pr', { params: { chave } }).then((r) => r.data),
  evolucao: (id: string) => alunoClient.get<Evolucao>(`/v1/aluno/exercicios/${id}/evolucao`).then((r) => r.data),
  evolucaoPorChave: (chave: string) =>
    alunoClient.get<Evolucao>('/v1/aluno/exercicios/evolucao', { params: { chave } }).then((r) => r.data),
  listMidia: (exercicioId: string) =>
    alunoClient.get<MidiaExercicio[]>(`/v1/aluno/exercicios/${exercicioId}/midia`).then((r) => r.data),
  midiaUploadUrl: (filename: string, contentType: string) =>
    alunoClient.post<{ upload_url: string; s3_key: string }>('/v1/aluno/midia/upload-url', {
      filename, content_type: contentType,
    }).then((r) => r.data),
  registrarMidia: (s3Key: string, tipo: string, exercicioId: string, exercicioNome?: string) =>
    alunoClient.post('/v1/aluno/midia', {
      s3_key: s3Key, tipo, exercicio_id: exercicioId, exercicio_nome: exercicioNome,
    }).then((r) => r.data),
  relato: (tipo: 'dor' | 'duvida', descricao: string, exercicioId?: string, exercicioNome?: string) =>
    alunoClient.post('/v1/aluno/relato', {
      tipo, descricao, exercicio_id: exercicioId, exercicio_nome: exercicioNome,
    }).then((r) => r.data),
  sessoes: (params?: { cursor?: string; limit?: number }) =>
    alunoClient
      .get<{ items: SessaoHistorico[]; next_cursor: string | null }>('/v1/aluno/sessoes', { params })
      .then((r) => r.data),
  sessaoDetalhe: (sessaoId: string) =>
    alunoClient.get<SessaoHistorico>(`/v1/aluno/sessoes/${sessaoId}`).then((r) => r.data),
  historicoMes: (ano: number, mes: number) =>
    alunoClient.get<HistoricoMes>('/v1/aluno/historico/mes', { params: { ano, mes } }).then((r) => r.data),
  /** Sessões que começaram em [inicio, fim) — o dia é recortado no cliente (fuso do aparelho). */
  sessoesNoIntervalo: (inicio: string, fim: string) =>
    alunoClient
      .get<{ sessoes: SessaoDoDia[] }>('/v1/aluno/historico/intervalo', { params: { de: inicio, ate: fim } })
      .then((r) => r.data.sessoes),

  notificacoes: (params?: { cursor?: string; limit?: number }) =>
    alunoClient
      .get<{ items: AlunoNotificacao[]; next_cursor: string | null }>('/v1/aluno/notificacoes', { params })
      .then((r) => r.data),
  notificacoesCount: () =>
    alunoClient.get<{ nao_lidas: number }>('/v1/aluno/notificacoes/count').then((r) => r.data),
  marcarNotificacaoLida: (ref: string) =>
    alunoClient.post('/v1/aluno/notificacoes/lida', { ref }).then((r) => r.data),
  feedExercicio: (exercicioId: string) =>
    alunoClient.get<FeedItem[]>(`/v1/aluno/exercicios/${exercicioId}/feed`).then((r) => r.data),
  feedPorChave: (chave: string, cursor?: string) =>
    alunoClient
      .get<{ items: FeedItem[]; next_cursor: string | null }>('/v1/aluno/exercicios/feed', { params: { chave, cursor } })
      .then((r) => r.data),
  comentarRelato: (body: { relato_sk: string; texto?: string; midias?: Array<{ s3_key: string; tipo: string }> }) =>
    alunoClient.post('/v1/aluno/relato/comentar', body).then((r) => r.data),
  criarPostagem: (
    exercicioId: string,
    body: {
      tipo: 'DOR' | 'DUVIDA' | 'EXECUCAO' | 'OUTRO'
      descricao?: string
      midias?: Array<{ s3_key: string; tipo: string }>
      exercicio_nome?: string
    },
  ) =>
    alunoClient
      .post<{ ok: number; post_id: string }>(`/v1/aluno/exercicios/${exercicioId}/postagem`, body)
      .then((r) => r.data),
  /** Postagem body-based: identifica o exercício pelo nome; id só quando está no programa atual. */
  criarPostagemV2: (body: {
    tipo: 'DOR' | 'DUVIDA' | 'EXECUCAO' | 'OUTRO'
    exercicio_nome: string
    exercicio_id?: string
    descricao?: string
    midias?: Array<{ s3_key: string; tipo: string }>
  }) =>
    alunoClient.post<{ ok: number; post_id: string }>('/v1/aluno/postagens', body).then((r) => r.data),
  comentarPost: (body: { post_sk: string; texto?: string; midias?: Array<{ s3_key: string; tipo: string }>; post_tipo?: string }) =>
    alunoClient.post('/v1/aluno/post/comentar', body).then((r) => r.data),

  // Feed global do personal
  feedGlobal: (params?: { cursor?: string; limit?: number }) =>
    alunoClient
      .get<{ items: PostGlobal[]; next_cursor: string | null }>('/v1/aluno/feed', { params })
      .then((r) => r.data),
  feedRecursos: () =>
    alunoClient.get<PostGlobal[]>('/v1/aluno/feed/recursos').then((r) => r.data),
  curtirFeed: (post_sk: string) =>
    alunoClient.post<{ curtido: boolean }>('/v1/aluno/feed/curtir', { post_sk }).then((r) => r.data),

  // Gamificação
  pontos: () =>
    alunoClient.get<{
      total?: number; semana_atual?: number; mes_atual?: number; log_recente?: PontoLog[]
      streak_atual?: number; streak_maximo?: number; multiplicador_atual?: number
    }>('/v1/aluno/pontos').then((r) => r.data),
  ranking: () =>
    alunoClient.get<RankingItem[]>('/v1/aluno/ranking').then((r) => r.data),
  badges: () =>
    alunoClient.get<Array<{ tipo: string; titulo: string; descricao: string; emoji: string; categoria: string; unlocked: boolean; unlocked_at?: string }>>('/v1/aluno/badges').then((r) => r.data),
  metas: () =>
    alunoClient.get<Array<{ meta_id: string; ts_id: string; tipo: string; titulo: string; descricao?: string; valor_alvo: number; unidade: string; status: string; criado_por: string; created_at: string; data_limite?: string; valor_atingido?: number; data_conclusao?: string }>>('/v1/aluno/metas').then((r) => r.data),
  criarMeta: (body: { tipo: string; titulo: string; descricao?: string; valor_alvo: number; unidade: string; exercicio_id?: string; campo_medida?: string; data_limite?: string }) =>
    alunoClient.post('/v1/aluno/metas', body).then((r) => r.data),
}

export interface PostGlobal {
  post_id: string
  post_sk: string
  personal_id: string
  tipo: 'ARTIGO' | 'DICA' | 'MOTIVACAO' | 'AVISO' | 'OUTRO' | 'RECURSO'
  texto: string
  midias: Array<{ s3_key: string; tipo: string; url?: string }>
  total_curtidas: number
  curtido_por_mim: boolean
  data_hora: string
}

export interface RankingItem {
  aluno_id: string
  nome: string
  total_pontos: number
  semana_atual: number
  mes_atual: number
  posicao: number
  eu: boolean
  foto_url?: string | null
}

export interface PontoLog {
  tipo: string
  pts: number
  descricao: string
  data_hora: string
}

/** Comprime, pede a presigned URL e sobe direto pro S3, depois registra vinculado ao exercício. */
export async function anexarMidiaExecucao(file: File, exercicioId: string, exercicioNome?: string) {
  const prepared = await prepareMediaForUpload(file)
  const { upload_url, s3_key } = await alunoApi.midiaUploadUrl(prepared.name, prepared.type)
  const putRes = await fetch(upload_url, {
    method: 'PUT',
    body: prepared,
    headers: { 'Content-Type': prepared.type, 'Cache-Control': MEDIA_CACHE_CONTROL },
  })
  if (!putRes.ok) throw new Error(`Falha no upload (${putRes.status})`)
  const tipo = prepared.type.startsWith('video') ? 'video_execucao' : 'foto_exercicio'
  return alunoApi.registrarMidia(s3_key, tipo, exercicioId, exercicioNome)
}

/** Comprime a foto de check-in, sobe pro S3 (presigned) e vincula à sessão finalizada. */
export async function enviarCheckin(sessaoId: string, file: File) {
  const prepared = await prepareMediaForUpload(file)
  const { upload_url, s3_key } = await alunoApi.midiaUploadUrl(prepared.name, prepared.type)
  const putRes = await fetch(upload_url, {
    method: 'PUT',
    body: prepared,
    headers: { 'Content-Type': prepared.type, 'Cache-Control': MEDIA_CACHE_CONTROL },
  })
  if (!putRes.ok) throw new Error(`Falha no upload (${putRes.status})`)
  return alunoApi.checkinSessao(sessaoId, s3_key)
}
