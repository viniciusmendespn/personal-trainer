import { describe, it, expect } from 'vitest'
import { montarTreinoPdf, nomeArquivoTreino, prescricaoTexto, textoPdf } from './treinoPdf'
import type { BlocoTreino, Exercicio } from '../types'

const ex = (n: number, extra: Partial<Exercicio> = {}) => ({
  exercicio_id: `e${n}`, treino_id: 't', aluno_id: 'a', nome: `Exercício ${n}`, ordem: n,
  series_prescritas: [{ series: 3, reps: '8-12', carga: '40' }], ...extra,
}) as Exercicio
const amrap = { id: 'b', nome: 'Metcon', formato: 'AMRAP', ordem: 0, params: { duracao_s: 900 } } as BlocoTreino

describe('textoPdf', () => {
  it('mantém acentos e remove o que a fonte não tem', () => {
    expect(textoPdf('Atenção 💪 à lombar — 3×10 “leve”…')).toBe('Atenção à lombar - 3×10 "leve"...')
  })
  it('recompõe acento decomposto', () => expect(textoPdf('flexão')).toBe('flexão'))
})

describe('prescricaoTexto', () => {
  it('usa kg implícito em força', () => expect(prescricaoTexto(ex(1))).toBe('3×8-12 · 40 kg'))
  it('mostra por round em AMRAP', () => {
    expect(prescricaoTexto(ex(1, { series_prescritas: [{ series: 1, reps: '10' }] }), amrap)).toBe('10 por round')
  })
  it('aceita o formato antigo sem series_prescritas', () => {
    expect(prescricaoTexto(ex(1, { series_prescritas: undefined, series: 3, reps_prescritas: '12' }))).toBe('3x12')
  })
})

describe('nomeArquivoTreino', () => {
  it('gera nome seguro sem repetir "treino"', () => {
    expect(nomeArquivoTreino('Treino A — Peito/Tríceps')).toBe('treino-a-peito-triceps.pdf')
    expect(nomeArquivoTreino('Pernas')).toBe('treino-pernas.pdf')
    expect(nomeArquivoTreino('💪')).toBe('treino-do-dia.pdf')
  })
})

describe('montarTreinoPdf', () => {
  it('pagina treino longo e aceita treino vazio, texto gigante e bloco sem exercício', () => {
    expect(montarTreinoPdf({ nome: 'A', exercicios: Array.from({ length: 12 }, (_, i) => ex(i)) }).getNumberOfPages()).toBeGreaterThan(1)
    expect(montarTreinoPdf({ nome: '', exercicios: [], blocos: [amrap] }).getNumberOfPages()).toBe(1)
    expect(montarTreinoPdf({ nome: 'A', exercicios: [ex(1, { observacoes: 'texto longo '.repeat(900) })] }).getNumberOfPages()).toBeGreaterThan(2)
  })
})
