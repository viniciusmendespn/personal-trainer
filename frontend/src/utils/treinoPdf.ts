// PDF do treino para o aluno consultar sem internet e registrar no app depois.
//
// Texto vetorial com jsPDF (não html2canvas como em exportPdf.ts): arquivo de poucos KB, nítido no
// zoom e com link de vídeo clicável. Página A5 porque a leitura é no celular — em A4 a letra
// ficaria minúscula na largura da tela — e ainda imprime bem.
//
// Importar SEMPRE de forma dinâmica: o jsPDF é pesado demais para entrar na abertura do app.
import { jsPDF } from 'jspdf'
import type { BlocoTreino, Exercicio } from '../types'
import { normalizeTipoExercicio } from '../types'
import { formatoBlocoLabel, sufixoPrescricaoBloco, fmtPrescricaoBloco } from '../components/exercicios/BlocosTreinoEditor'
import { fmtPrescricaoFlat, fmtSerieCompacta } from '../components/exercicios/SeriesPrescritasEditor'

export interface TreinoPdf {
  nome: string
  observacoes?: string | null
  personalNome?: string | null
  /** Só no PDF baixado pelo personal, que imprime treinos de vários alunos. */
  alunoNome?: string | null
  blocos?: BlocoTreino[]
  exercicios: Exercicio[]
  geradoEm?: Date
}

/** A fonte padrão do PDF só tem Latin-1: emoji e símbolos fora dela sairiam como lixo e ainda
 * desmontariam o espaçamento da linha inteira. Troca o que tem equivalente e descarta o resto. */
export function textoPdf(s: string): string {
  return s.normalize('NFC')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/[‐-―−]/g, '-').replace(/…/g, '...').replace(/•/g, '-')
    .replace(/[→➡]/g, '->').replace(/≥/g, '>=').replace(/≤/g, '<=')
    .replace(/\t/g, ' ').replace(/\r/g, '')
    .replace(/[^\n\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/ {2,}/g, ' ').trim()
}

/** Prescrição em texto — mesmas regras da prévia do treino no app. */
export function prescricaoTexto(ex: Exercicio, bloco?: BlocoTreino): string {
  const tipo = normalizeTipoExercicio(ex.tipo_exercicio)
  const un = { tipo, unidadeCarga: ex.unidade_carga, unidadeReps: ex.unidade_reps }
  const series = ex.series_prescritas
  if (!series?.length) return fmtPrescricaoFlat(ex, un)
  const pontuavel = !!bloco && bloco.formato !== 'LIVRE' && !bloco.aquecimento
  const sufixo = sufixoPrescricaoBloco(bloco)
  if (pontuavel || sufixo) return [fmtPrescricaoBloco(series, ex.unidade_reps), sufixo].filter(Boolean).join(' ')
  return series.map((s) => fmtSerieCompacta(s, un) + (s.aquecimento ? ' (aquec.)' : '')).join(' + ')
}

/** Quantos espaços de anotação desenhar. Em WOD o resultado é do bloco, não da série. */
function espacosParaAnotar(ex: Exercicio, bloco?: BlocoTreino): number {
  if (bloco && bloco.formato !== 'LIVRE' && !bloco.aquecimento) return 0
  const rounds = bloco?.params?.rounds ?? 0
  const n = rounds > 1 ? rounds
    : ex.series_prescritas?.length ? ex.series_prescritas.reduce((t, s) => t + (Number(s.series) || 1), 0)
    : ex.series ?? 1
  return Math.min(Math.max(n, 1), 12)
}

function fmtDescanso(s: number): string {
  if (s < 60) return `${s}s`
  return s % 60 ? `${Math.floor(s / 60)}min ${s % 60}s` : `${s / 60}min`
}

export function nomeArquivoTreino(nome: string): string {
  const slug = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return slug.startsWith('treino') ? `${slug}.pdf` : `treino-${slug || 'do-dia'}.pdf`
}

type Linha = { texto: string; tam: number; negrito?: boolean; cor?: number; link?: string }

export function montarTreinoPdf({ nome, observacoes, personalNome, alunoNome, blocos = [], exercicios, geradoEm = new Date() }: TreinoPdf): jsPDF {
  const pdf = new jsPDF({ unit: 'pt', format: 'a5', compress: true })
  const W = pdf.internal.pageSize.getWidth()
  const H = pdf.internal.pageSize.getHeight()
  const M = 28
  const FIM = H - 34
  let y = M

  const altura = (l: { tam: number }) => l.tam * 1.32
  const quebrar = (l: Linha, larg: number): Linha[] => {
    const t = textoPdf(l.texto)
    if (!t) return []
    pdf.setFont('helvetica', l.negrito ? 'bold' : 'normal').setFontSize(l.tam)
    return (pdf.splitTextToSize(t, larg) as string[]).map((texto) => ({ ...l, texto }))
  }
  const garantir = (h: number) => {
    if (y + h > FIM && y > M) { pdf.addPage(); y = M }
  }
  const escrever = (linhas: Linha[], x: number) => {
    for (const l of linhas) {
      garantir(altura(l))
      pdf.setFont('helvetica', l.negrito ? 'bold' : 'normal').setFontSize(l.tam).setTextColor(l.cor ?? 30)
      if (l.link) {
        pdf.setTextColor(37, 84, 190)
        pdf.textWithLink(l.texto, x, y + l.tam, { url: l.link })
      } else {
        pdf.text(l.texto, x, y + l.tam)
      }
      y += altura(l)
    }
  }

  escrever(quebrar({ texto: nome || 'Treino', tam: 18, negrito: true }, W - 2 * M), M)
  const cabecalho = [
    alunoNome && `Aluno: ${alunoNome}`,
    personalNome && `Personal: ${personalNome}`,
    `Baixado em ${geradoEm.toLocaleDateString('pt-BR')}`,
  ].filter(Boolean).join(' · ')
  escrever(quebrar({ texto: cabecalho, tam: 9, cor: 110 }, W - 2 * M), M)
  if (observacoes) {
    y += 4
    escrever(quebrar({ texto: observacoes, tam: 10, cor: 70 }, W - 2 * M), M)
  }
  y += 8

  let numero = 0
  const desenharEx = (ex: Exercicio, bloco?: BlocoTreino) => {
    numero += 1
    const x = M + 20
    const larg = W - M - x
    const substitutos = ex.substitutos_efetivos ?? ex.substitutos ?? []
    const linhas = [
      ...quebrar({ texto: ex.nome + (ex.aquecimento && !bloco?.aquecimento ? ' (aquecimento)' : ''), tam: 12, negrito: true }, larg),
      ...quebrar({ texto: prescricaoTexto(ex, bloco), tam: 11, cor: 50 }, larg),
      ...(ex.intervalo_s ? quebrar({ texto: `Descanso: ${fmtDescanso(ex.intervalo_s)}`, tam: 9.5, cor: 100 }, larg) : []),
      ...(ex.observacoes ? quebrar({ texto: ex.observacoes, tam: 9.5, cor: 80 }, larg) : []),
      ...(substitutos.length
        ? quebrar({ texto: `Pode trocar por: ${substitutos.map((s) => s.nome).join(', ')}`, tam: 9.5, cor: 100 }, larg)
        : []),
      ...(ex.video_url && /^https?:\/\//i.test(ex.video_url) ? [{ texto: 'Ver vídeo', tam: 9.5, link: ex.video_url }] : []),
    ]
    const n = espacosParaAnotar(ex, bloco)
    const COLS = 4
    const GAP = 6
    const BH = 22
    const bw = (larg - GAP * (COLS - 1)) / COLS
    const hAnotar = n ? Math.ceil(n / COLS) * (BH + GAP) + 2 : 0
    // Exercício não se parte entre páginas — salvo se sozinho já passar de uma página inteira.
    garantir(Math.min(linhas.reduce((t, l) => t + altura(l), 0) + hAnotar + 8, FIM - M))

    pdf.setFont('helvetica', 'bold').setFontSize(12).setTextColor(120)
    pdf.text(`${numero}.`, M, y + 12)
    escrever(linhas, x)
    if (n) {
      y += 4
      for (let i = 0; i < n; i++) {
        if (i % COLS === 0) garantir(BH)
        const bx = x + (i % COLS) * (bw + GAP)
        pdf.setDrawColor(190).setLineWidth(0.6).roundedRect(bx, y, bw, BH, 3, 3)
        pdf.setFont('helvetica', 'normal').setFontSize(7).setTextColor(140)
        pdf.text(`${i + 1}ª`, bx + 3, y + 8)
        if (i % COLS === COLS - 1 || i === n - 1) y += BH + GAP
      }
    }
    y += 4
    if (y < FIM) pdf.setDrawColor(225).setLineWidth(0.5).line(M, y, W - M, y)
    y += 8
  }

  const ordenados = blocos.slice().sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
  const exs = exercicios.slice().sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
  const ids = new Set(ordenados.map((b) => b.id))
  for (const b of ordenados) {
    const doBloco = exs.filter((e) => e.bloco_id === b.id)
    if (!b.descanso && !doBloco.length) continue
    const label = formatoBlocoLabel(b)
    const titulo = b.descanso ? (label ?? 'Descanso') : [b.nome, label].filter(Boolean).join('  |  ')
    garantir(b.descanso ? 24 : 90) // título de bloco nunca fica órfão no pé da página
    escrever(quebrar({ texto: titulo, tam: b.descanso ? 10 : 12.5, negrito: true, cor: b.descanso ? 100 : 30 }, W - 2 * M), M)
    y += 6
    doBloco.forEach((e) => desenharEx(e, b))
  }
  const soltos = exs.filter((e) => !e.bloco_id || !ids.has(e.bloco_id))
  soltos.forEach((e) => desenharEx(e))

  const total = pdf.getNumberOfPages()
  for (let p = 1; p <= total; p++) {
    pdf.setPage(p)
    pdf.setFont('helvetica', 'normal').setFontSize(8).setTextColor(130)
    pdf.text('Depois do treino, registre no app: app.coachpilot.com.br', M, H - 18)
    pdf.text(`${p}/${total}`, W - M, H - 18, { align: 'right' })
  }
  return pdf
}

export function gerarTreinoPdf(dados: TreinoPdf): Blob {
  return montarTreinoPdf(dados).output('blob')
}
