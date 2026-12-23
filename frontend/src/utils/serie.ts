import type { TipoExercicio } from '../types'

/** Uma série executada, como o backend grava em `series_exec`. */
export interface SerieExecutada {
  carga?: string
  reps?: number
  contexto?: boolean
}

export interface UnidadesExercicio {
  tipo: TipoExercicio
  unidadeCarga?: string | null
  unidadeReps?: string | null
}

/** Rótulo de uma série executada ("12 reps · 60 kg"). Fonte única: antes existiam três
 * cópias divergentes (detalhe da sessão + as duas "última vez"), e só esta tratava
 * unidade nula. */
export function fmtSerieExecutada(s: SerieExecutada, { tipo, unidadeCarga, unidadeReps }: UnidadesExercicio): string {
  // `||` cobre null/undefined/'' — default params só cobrem undefined, e o backend grava null
  // p/ FORÇA (kg/reps implícitos), o que renderizava a unidade literal "null".
  const uc = unidadeCarga || 'kg'
  const ur = unidadeReps || 'reps'
  // Anotação dentro de bloco de WOD (contexto): só a carga usada — o resultado é o score do bloco
  if (s.contexto || (s.reps == null && s.carga)) {
    return s.carga ? `Carga usada: ${s.carga} ${uc}` : '—'
  }
  if (tipo === 'PERFORMANCE') {
    // 2ª medida (spec CROSSFIT §3.6): carga registrada em PERFORMANCE é contexto (ex.: min, kcal)
    const extra = s.carga ? ` · ${s.carga} ${unidadeCarga || ''}`.trimEnd() : ''
    return s.reps != null ? `${s.reps} ${ur}`.trimEnd() + extra : '—'
  }
  return `${s.reps != null ? `${s.reps} ${ur}` : '—'}${s.carga ? ` · ${s.carga} ${uc}` : ''}`
}

/** Reps prescritas → valor inicial do campo de registro do aluno. Texto do personal é livre:
 * número puro vira ele mesmo; faixa ("8-12", "8 a 12") vira o MENOR valor, para quem só confirma
 * não registrar mais do que fez. Falha, AMRAP, tempo, pirâmide etc. ficam em branco — não há
 * número honesto para sugerir. Só vale para FORÇA: em PERFORMANCE o campo é o resultado medido
 * e gera recorde, então quem informa é o aluno. */
export function repsSugeridas(reps: string | number | null | undefined, tipo: TipoExercicio): string {
  if (tipo === 'PERFORMANCE' || reps == null) return ''
  const m = String(reps).trim().match(/^(\d{1,3})(?:\s*(?:-|–|—|a|à|até)\s*(\d{1,3}))?(?:\s*(?:x|reps?|repetições))?\.?$/i)
  if (!m) return ''
  const n = m[2] ? Math.min(Number(m[1]), Number(m[2])) : Number(m[1])
  return n > 0 ? String(n) : ''
}

/** Filtra o que o aluno digita em reps: dígitos e um único separador decimal, vírgula OU ponto
 * (meia repetição: "8,5"). Descartar a vírgula transformava 8,5 em 85. */
export function sanitizeReps(v: string): string {
  const limpo = v.replace(/[^\d.,]/g, '')
  const sep = limpo.search(/[.,]/)
  return sep === -1 ? limpo : limpo.slice(0, sep + 1) + limpo.slice(sep + 1).replace(/[.,]/g, '')
}

/** Texto do campo de reps → número a gravar; null quando não há número ("" ou só o separador). */
export function parseReps(v: string): number | null {
  if (!/\d/.test(v)) return null
  const n = Number(v.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
