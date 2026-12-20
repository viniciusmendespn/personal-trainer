import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
import { retroApi, retroAno, retroNoAr, type RetroPersonal } from '../../api/retrospectiva'
import { RetroBanner } from './RetroBanner'
import { RetroCompartilhar } from './RetroCompartilhar'
import { buildRetroPersonalTree } from './RetroShareCard'
import {
  Calendario12, CountUp, Ilustracao, precarregarIlustracoes, DIAS_SEMANA, Gigante, Kicker, Linha, MESES, MESES_CURTOS, RetroStories, Sub, Titulo, fmtInt,
  type RetroSlide,
} from './RetroStories'

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

/** Receita fica escondida por padrão: o personal pode estar mostrando a tela para alguém. */
function SlideReceita({ r }: { r: RetroPersonal }) {
  const [ver, setVer] = useState(false)
  const max = Math.max(1, ...r.receita_por_mes)
  const melhor = r.receita_por_mes.indexOf(Math.max(...r.receita_por_mes))
  return <>
    <Ilustracao nome="moedas" tamanho="w-28 h-28" />
    <Kicker>Financeiro</Kicker>
    <Titulo delay={100}>Recebido pelo CoachPilot em {r.ano}</Titulo>
    <div className="retro-rise flex items-center gap-3 my-4" style={{ animationDelay: '300ms' }}>
      <p className={`font-display text-5xl font-extrabold text-energy transition ${ver ? '' : 'blur-md'}`}>
        {ver ? <CountUp valor={r.receita_total} /> : '00.000'}
      </p>
      <button onClick={() => setVer((v) => !v)} aria-label={ver ? 'Ocultar valor' : 'Mostrar valor'}
        className="p-2 rounded-full bg-white/15">{ver ? <EyeOff size={18} /> : <Eye size={18} />}</button>
    </div>
    <div className="retro-rise flex items-end gap-1.5 h-32 w-full" style={{ animationDelay: '500ms' }}>
      {r.receita_por_mes.map((v, k) => (
        <div key={k} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
          <div className={`w-full rounded-t ${k === melhor ? 'bg-energy' : 'bg-white/30'}`}
            style={{ height: `${Math.max(3, (v / max) * 100)}%` }} />
          <span className="text-[9px] text-white/60">{MESES_CURTOS[k]}</span>
        </div>
      ))}
    </div>
    <Sub delay={900}>Melhor mês: <strong className="text-energy">{MESES[melhor]}</strong>{ver ? ` (${brl(r.receita_por_mes[melhor])})` : ''}.</Sub>
  </>
}

function slidesPersonal(r: RetroPersonal): RetroSlide[] {
  const max = Math.max(1, ...Object.values(r.dias))
  const nivel = (d: string) => {
    const v = r.dias[d] ?? 0
    return v ? Math.min(4, Math.ceil((v / max) * 4)) : 0
  }
  const s: RetroSlide[] = []

  s.push({
    key: 'intro', confete: true, duracao: 4500, render: () => <>
      <Kicker>Retrospectiva {r.ano}</Kicker>
      <p className="retro-rise font-display text-5xl font-extrabold leading-tight mt-4" style={{ animationDelay: '200ms' }}>
        {r.nome ? <>{r.nome},<br /></> : null}olha o que você construiu.
      </p>
      <Sub>Seu {r.ano} como treinador, em números.</Sub>
      <p className="retro-rise text-xs text-white/50 mt-10" style={{ animationDelay: '1200ms' }}>Toque para avançar ›</p>
    </>,
  })

  s.push({
    key: 'sessoes', render: () => <>
      <Ilustracao nome="prancheta" />
      <Kicker>Seus alunos treinaram</Kicker>
      <Gigante><CountUp valor={r.sessoes} /></Gigante>
      <Titulo>vezes com a sua prescrição</Titulo>
      <Sub>Em {fmtInt(r.dias_com_treino)} dias diferentes do ano teve aluno seu treinando.</Sub>
    </>,
  })

  s.push({
    key: 'calendario', duracao: 8000, render: () => <>
      <Kicker>O ano da sua carteira</Kicker>
      <div className="mt-5 w-full flex justify-center"><Calendario12 ano={r.ano} nivel={nivel} /></div>
      {r.dia_recorde && (
        <Sub delay={2200}>Dia mais movimentado: <strong className="text-energy">
          {new Date(`${r.dia_recorde.data}T12:00:00`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })}
        </strong>, com {r.dia_recorde.sessoes} treinos.</Sub>
      )}
    </>,
  })

  s.push({
    key: 'alunos', render: () => <>
      <Ilustracao nome="halteres" tamanho="w-28 h-28" />
      <Kicker>Sua carteira</Kicker>
      <div className="w-full space-y-3 mt-6">
        <Linha emoji="🏋️" rotulo="Alunos que treinaram no ano" valor={<CountUp valor={r.alunos_treinaram} delay={300} />} delay={200} />
        <Linha emoji="✨" rotulo={`Alunos novos em ${r.ano}`} valor={<CountUp valor={r.alunos_novos} delay={600} />} delay={500} />
        {r.mes_favorito && <Linha emoji="📈" rotulo="Mês mais forte" valor={MESES[r.mes_favorito - 1]} delay={800} />}
        {r.dia_semana_favorito !== null && <Linha emoji="📅" rotulo="Dia mais cheio da semana" valor={DIAS_SEMANA[r.dia_semana_favorito]} delay={1100} />}
      </div>
    </>,
  })

  if (r.top_alunos.length) {
    s.push({
      key: 'top', render: () => <>
        <Ilustracao nome="podio" />
        <Kicker>Mais assíduos</Kicker>
        <Titulo delay={100}>Os alunos que mais apareceram</Titulo>
        <div className="w-full space-y-3 mt-6">
          {r.top_alunos.map((a, k) => (
            <Linha key={k} emoji={['🥇', '🥈', '🥉'][k]} rotulo={`${a.dias} dias de treino`} valor={a.nome} delay={300 + k * 350} />
          ))}
        </div>
        <Sub delay={1500}>Que tal mandar um parabéns para eles? 💬</Sub>
      </>,
    })
  }

  if (r.receita_total > 0) s.push({ key: 'receita', render: () => <SlideReceita r={r} /> })

  s.push({
    key: 'persona', confete: true, render: () => <>
      <Kicker>Seu perfil de {r.ano}</Kicker>
      <div className="relative mt-4">
        <Ilustracao nome="trofeu" tamanho="w-44 h-44" />
        <span className="retro-pop absolute -right-2 bottom-2 text-5xl" style={{ animationDelay: '500ms' }}>{r.persona.emoji}</span>
      </div>
      <p className="retro-rise retro-glow font-display text-4xl font-extrabold text-energy mt-4" style={{ animationDelay: '600ms' }}>{r.persona.titulo}</p>
      <Sub delay={1000}>{r.persona.texto}</Sub>
    </>,
  })

  s.push({
    key: 'fim', render: () => <>
      <Ilustracao nome="brinde" tamanho="w-40 h-40" />
      <Titulo delay={0}>Obrigado por fazer parte do CoachPilot em {r.ano}.</Titulo>
      <Sub delay={300}>Seus alunos também ganharam a retrospectiva deles no app. Em 2027 tem mais. 🚀</Sub>
      <div className="w-full mt-8 flex justify-center">
        <RetroCompartilhar arquivo={`meu-${r.ano}-treinador-coachpilot.png`} titulo={`Meu ${r.ano} como treinador`}
          montar={(fundo) => buildRetroPersonalTree(r, fundo)} />
      </div>
    </>,
  })
  return s
}

/** Banner + stories da retrospectiva no portal do personal (Visão geral). */
export function RetroPersonalEntrada() {
  const noAr = retroNoAr()
  const { data } = useQuery({
    queryKey: ['retro-personal', retroAno()],
    queryFn: retroApi.personal,
    enabled: noAr,
    staleTime: 30 * 60_000,
    retry: false,
  })
  const [aberto, setAberto] = useState(false)
  const slides = useMemo(() => (data ? slidesPersonal(data) : []), [data])
  if (!noAr || !data?.disponivel) return null
  return (
    <>
      <RetroBanner ano={data.ano}
        titulo={`Sua retrospectiva ${data.ano} chegou 🎉`}
        subtitulo={`${fmtInt(data.sessoes)} treinos dos seus alunos ✨`}
        onAbrir={() => { precarregarIlustracoes(['prancheta', 'halteres', 'podio', 'moedas', 'trofeu', 'brinde']); setAberto(true) }} />
      {aberto && <RetroStories slides={slides} onClose={() => setAberto(false)} />}
    </>
  )
}
