import type { ReactElement } from 'react'
import type { RetroAluno, RetroPersonal } from '../../api/retrospectiva'

// Árvores para o Satori (story 1080×1920). Regras: só div/span/img, `display:flex` em todo
// container com mais de um filho, sem grid e NUNCA estilo com valor `undefined`.
// Sem emoji: o Satori não tem fonte de emoji e desenharia um quadrado vazio.

const C = { text: '#f6f5fb', muted: '#b9b7c8', energy: '#a3e635', orange: '#fb923c', card: 'rgba(255,255,255,0.08)' }
const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ']
const NIVEL = ['rgba(255,255,255,0.08)', 'rgba(163,230,53,0.45)', 'rgba(163,230,53,0.7)', '#a3e635', '#d9f99d']
const CELL = 28
const GAP = 4

const n = (v: number) => Math.round(v).toLocaleString('pt-BR')

function heatmap(ano: number, nivel: (dia: string) => number): ReactElement {
  const meses = MESES.map((rotulo, m) => {
    const diasNoMes = new Date(ano, m + 1, 0).getDate()
    const offset = (new Date(ano, m, 1).getDay() + 6) % 7
    const celulas: ReactElement[] = []
    for (let i = 0; i < offset; i++) celulas.push(<div key={`o${i}`} style={{ width: CELL, height: CELL }} />)
    for (let d = 1; d <= diasNoMes; d++) {
      const dia = `${ano}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      celulas.push(<div key={d} style={{ width: CELL, height: CELL, borderRadius: 5, background: NIVEL[Math.min(nivel(dia), 4)] }} />)
    }
    return (
      <div key={m} style={{ display: 'flex', flexDirection: 'column', width: 7 * CELL + 6 * GAP }}>
        <div style={{ display: 'flex', fontSize: 22, color: C.muted, fontWeight: 700, marginBottom: 8, letterSpacing: 2 }}>{rotulo}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: GAP }}>{celulas}</div>
      </div>
    )
  })
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 28, width: 936 }}>{meses}</div>
  )
}

function stat(rotulo: string, valor: string, cor = C.text): ReactElement {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 456, padding: '26px 30px', borderRadius: 28, background: C.card }}>
      <div style={{ display: 'flex', fontSize: 24, color: C.muted, letterSpacing: 1 }}>{rotulo}</div>
      <div style={{ display: 'flex', fontSize: 52, fontFamily: 'Sora', fontWeight: 800, color: cor, marginTop: 6 }}>{valor}</div>
    </div>
  )
}

function moldura(fundo: string | null, filhos: ReactElement[]): ReactElement {
  return (
    <div style={{ display: 'flex', position: 'relative', width: 1080, height: 1920, background: '#06050a', fontFamily: 'Inter', color: C.text }}>
      {fundo ? <img src={fundo} width={1080} height={1920} style={{ position: 'absolute', top: 0, left: 0, width: 1080, height: 1920 }} /> : <div style={{ display: 'flex' }} />}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', position: 'relative', width: 1080, height: 1920, padding: '120px 72px 90px' }}>
        {filhos}
      </div>
    </div>
  )
}

function cabecalho(ano: number, linha: string): ReactElement {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div style={{ display: 'flex', fontSize: 30, letterSpacing: 8, color: C.muted }}>{linha}</div>
      <div style={{ display: 'flex', fontSize: 120, fontFamily: 'Sora', fontWeight: 800, color: C.text, lineHeight: 1.05 }}>{`Meu ${ano}`}</div>
    </div>
  )
}

function destaque(valor: string, rotulo: string): ReactElement {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', marginTop: 36, marginBottom: 40 }}>
      <div style={{ display: 'flex', fontSize: 190, fontFamily: 'Sora', fontWeight: 800, color: C.energy, lineHeight: 0.9 }}>{valor}</div>
      <div style={{ display: 'flex', flexDirection: 'column', marginLeft: 24, marginBottom: 12, fontSize: 40, fontWeight: 700, lineHeight: 1.1 }}>
        {rotulo.split(' ').map((p, i) => <div key={i} style={{ display: 'flex' }}>{p}</div>)}
      </div>
    </div>
  )
}

function rodape(persona: string, assinatura: string): ReactElement {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: 'auto' }}>
      <div style={{ display: 'flex', fontSize: 40, fontFamily: 'Sora', fontWeight: 700, color: C.orange }}>{persona}</div>
      <div style={{ display: 'flex', fontSize: 26, color: C.muted, marginTop: 14 }}>{assinatura}</div>
    </div>
  )
}

export function buildRetroAlunoTree(r: RetroAluno, fundo: string | null): ReactElement {
  const dias = new Set(r.dias)
  const horas = Math.round(r.tempo_total_segundos / 3600)
  const volume = r.volume_total_kg >= 1000 ? `${n(r.volume_total_kg / 1000)} t` : `${n(r.volume_total_kg)} kg`
  return moldura(fundo, [
    cabecalho(r.ano, 'NO COACHPILOT'),
    destaque(n(r.dias_treinados), 'dias treinados'),
    heatmap(r.ano, (d) => (dias.has(d) ? 3 : 0)),
    <div key="stats" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 24, width: 936, marginTop: 48 }}>
      {stat('Horas treinando', `${n(horas)} h`)}
      {stat('Maior sequência', `${r.maior_sequencia_dias} dias`, C.orange)}
      {stat('Volume levantado', volume)}
      {stat('Calorias (aprox.)', n(r.calorias_estimadas))}
    </div>,
    rodape(r.persona.titulo,
      r.personal_nome ? `Treinando com ${r.personal_nome} · coachpilot.com.br` : 'coachpilot.com.br'),
  ])
}

export function buildRetroPersonalTree(r: RetroPersonal, fundo: string | null): ReactElement {
  const max = Math.max(1, ...Object.values(r.dias))
  const nivel = (d: string) => {
    const v = r.dias[d] ?? 0
    return v ? Math.min(4, Math.ceil((v / max) * 4)) : 0
  }
  return moldura(fundo, [
    cabecalho(r.ano, 'COMO TREINADOR'),
    destaque(n(r.sessoes), 'treinos dos alunos'),
    heatmap(r.ano, nivel),
    <div key="stats" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 24, width: 936, marginTop: 48 }}>
      {stat('Alunos treinando', n(r.alunos_treinaram))}
      {stat('Alunos novos', n(r.alunos_novos), C.orange)}
      {stat('Dias com treino', n(r.dias_com_treino))}
      {stat('Maior sequência', `${r.maior_sequencia_dias} dias`)}
    </div>,
    rodape(r.persona.titulo, 'Gestão de treinos com CoachPilot · coachpilot.com.br'),
  ])
}
