import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { retroApi, retroAno, retroNoAr, type RetroAluno } from '../../api/retrospectiva'
import { RetroBanner } from './RetroBanner'
import { RetroCompartilhar } from './RetroCompartilhar'
import { buildRetroAlunoTree } from './RetroShareCard'
import {
  Calendario12, CountUp, Ilustracao, precarregarIlustracoes, DIAS_SEMANA, Gigante, Kicker, Linha, MESES, RetroStories, Sub, Titulo, fmtInt,
  type RetroSlide,
} from './RetroStories'

const ILUSTRACOES_ALUNO = ['calendario', 'cronometro', 'chama', 'anilha', 'halteres', 'brigadeiro', 'trofeu', 'brinde']

const PERIODO: Record<string, string> = {
  MANHA_CEDO: 'Você é do time que treina cedinho 🌅',
  MANHA: 'Suas manhãs foram de treino ☀️',
  TARDE: 'A tarde era o seu horário sagrado 🌤️',
  NOITE: 'A noite era sua: treino depois do dia cheio 🌙',
}

function slidesAluno(r: RetroAluno): RetroSlide[] {
  const dias = new Set(r.dias)
  const horas = r.tempo_total_segundos / 3600
  const s: RetroSlide[] = []

  s.push({
    key: 'intro', confete: true, duracao: 4500, render: () => <>
      <Kicker>Retrospectiva {r.ano}</Kicker>
      <p className="retro-rise font-display text-5xl font-extrabold leading-tight mt-4" style={{ animationDelay: '200ms' }}>
        {r.nome ? <>{r.nome},<br /></> : null}que ano!
      </p>
      <Sub>Bora relembrar tudo o que você construiu em {r.ano}?</Sub>
      <p className="retro-rise text-xs text-white/50 mt-10" style={{ animationDelay: '1200ms' }}>Toque para avançar ›</p>
    </>,
  })

  s.push({
    key: 'dias', render: () => <>
      <Ilustracao nome="calendario" />
      <Kicker>Em {r.ano} você apareceu</Kicker>
      <Gigante><CountUp valor={r.dias_treinados} /></Gigante>
      <Titulo>dias para treinar</Titulo>
      <Sub>Foram {fmtInt(r.sessoes)} treinos concluídos. Cada um deles foi uma escolha sua.</Sub>
    </>,
  })

  s.push({
    key: 'calendario', duracao: 8000, render: () => <>
      <Kicker>Seu ano, dia por dia</Kicker>
      <div className="mt-5 w-full flex justify-center">
        <Calendario12 ano={r.ano} nivel={(d) => (dias.has(d) ? 3 : 0)} />
      </div>
      {r.mes_favorito && (
        <Sub delay={2200}>Seu mês mais forte foi <strong className="text-energy">{MESES[r.mes_favorito - 1]}</strong>, com {r.dias_por_mes[r.mes_favorito - 1]} dias de treino.</Sub>
      )}
    </>,
  })

  if (horas >= 1) {
    const diasInteiros = horas / 24
    s.push({
      key: 'tempo', render: () => <>
        <Ilustracao nome="cronometro" />
        <Kicker>Tempo de treino ativo</Kicker>
        <Gigante><CountUp valor={horas} /></Gigante>
        <Titulo>horas se dedicando a você</Titulo>
        <Sub>{diasInteiros >= 1
          ? <>Isso dá {diasInteiros.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dias inteiros, sem parar. ⏱️</>
          : <>O equivalente a {Math.max(1, Math.round(horas / 2))} filmes de 2 horas. 🎬</>}</Sub>
      </>,
    })
  }

  s.push({
    key: 'sequencia', render: () => <>
      <Ilustracao nome="chama" tamanho="w-28 h-28" />
      <Kicker>Constância</Kicker>
      <Titulo delay={100}>Suas maiores sequências</Titulo>
      <div className="w-full space-y-3 mt-6">
        <Linha emoji="🔥" rotulo="Dias seguidos" valor={<><CountUp valor={r.maior_sequencia_dias} delay={400} /> dias</>} delay={300} />
        <Linha emoji="📅" rotulo="Semanas seguidas" valor={<><CountUp valor={r.maior_sequencia_semanas} delay={700} /> semanas</>} delay={600} />
      </div>
      <Sub delay={1100}>{r.maior_sequencia_semanas >= 8 ? 'Isso não é sorte, é disciplina.' : 'Em 2027, a meta é bater esse número.'}</Sub>
    </>,
  })

  if (r.dia_semana_favorito !== null || r.periodo_favorito) {
    s.push({
      key: 'ritmo', render: () => <>
        <Kicker>Seu ritmo</Kicker>
        {r.dia_semana_favorito !== null && <>
          <Titulo delay={150}>Seu dia favorito para treinar era</Titulo>
          <Gigante delay={400} cor="text-orange-400"><span className="text-6xl">{DIAS_SEMANA[r.dia_semana_favorito]}</span></Gigante>
        </>}
        {r.periodo_favorito && <Sub delay={900}>{PERIODO[r.periodo_favorito]}</Sub>}
      </>,
    })
  }

  if (r.volume_total_kg > 0) {
    const t = r.volume_total_kg / 1000
    s.push({
      key: 'forca', render: () => <>
        <Ilustracao nome="anilha" tamanho="w-28 h-28" />
        <Kicker>Força</Kicker>
        <Titulo delay={100}>Somando todas as séries, você levantou</Titulo>
        <Gigante delay={350}>{t >= 1 ? <><CountUp valor={t} decimais={t < 10 ? 1 : 0} /> t</> : <><CountUp valor={r.volume_total_kg} /> kg</>}</Gigante>
        {t >= 1 && <Sub delay={900}>É como erguer uns {fmtInt(Math.max(1, t))} carros populares. 🚗</Sub>}
        {r.prs_total > 0 && (
          <div className="w-full mt-5">
            <Linha emoji="🏆" rotulo={`${r.prs_total} recordes pessoais`}
              valor={r.pr_destaque ? `${r.pr_destaque.exercicio}: ${fmtInt(r.pr_destaque.carga)} kg` : 'Superou a si mesmo'} delay={1300} />
          </div>
        )}
      </>,
    })
  }

  if (r.top_grupos.length) {
    s.push({
      key: 'grupos', render: () => <>
        <Ilustracao nome="halteres" />
        <Kicker>O que você mais treinou</Kicker>
        <div className="w-full space-y-3 mt-6">
          {r.top_grupos.map((g, k) => (
            <Linha key={g} emoji={['🥇', '🥈', '🥉'][k]} rotulo={`${k + 1}º lugar`} valor={g} delay={250 + k * 350} />
          ))}
        </div>
      </>,
    })
  }

  if (r.calorias_estimadas > 0) {
    s.push({
      key: 'calorias', render: () => <>
        <Ilustracao nome="brigadeiro" tamanho="w-28 h-28" />
        <Kicker>Energia</Kicker>
        <Titulo delay={100}>Você queimou cerca de</Titulo>
        <Gigante delay={350} cor="text-orange-400">≈ <CountUp valor={r.calorias_estimadas} /></Gigante>
        <Titulo delay={700}>calorias</Titulo>
        <Sub delay={1100}>Dá uns {fmtInt(Math.max(1, r.calorias_estimadas / 100))} brigadeiros. Pode comer um na ceia. 😉</Sub>
      </>,
    })
  }

  const ev = r.evolucao_corporal
  if (ev && (ev.peso_inicio !== undefined || ev.percentual_gordura_inicio !== undefined)) {
    s.push({
      key: 'corpo', render: () => <>
        <Kicker>Sua evolução</Kicker>
        <Titulo delay={100}>{ev.avaliacoes} avaliações ao longo do ano</Titulo>
        <div className="w-full space-y-3 mt-6">
          {ev.peso_inicio !== undefined && ev.peso_fim !== undefined && (
            <Linha emoji="⚖️" rotulo="Peso" valor={`${fmtInt(ev.peso_inicio)} kg → ${fmtInt(ev.peso_fim)} kg`} delay={300} />
          )}
          {ev.percentual_gordura_inicio !== undefined && ev.percentual_gordura_fim !== undefined && (
            <Linha emoji="📉" rotulo="% de gordura"
              valor={`${ev.percentual_gordura_inicio.toLocaleString('pt-BR')}% → ${ev.percentual_gordura_fim.toLocaleString('pt-BR')}%`} delay={600} />
          )}
        </div>
      </>,
    })
  }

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
      <Titulo delay={0}>{r.personal_nome ? `Obrigado por treinar com ${r.personal_nome} em ${r.ano}.` : `Obrigado por treinar com a gente em ${r.ano}.`}</Titulo>
      <Sub delay={300}>Que 2027 venha com ainda mais treinos. 🚀</Sub>
      <div className="w-full mt-8 flex justify-center">
        <RetroCompartilhar arquivo={`meu-${r.ano}-coachpilot.png`} titulo={`Meu ${r.ano} no CoachPilot`}
          montar={(fundo) => buildRetroAlunoTree(r, fundo)} />
      </div>
    </>,
  })
  return s
}

/** Banner + stories da retrospectiva no app do aluno. Só aparece na janela da campanha e
 *  para quem treinou o suficiente no ano (`disponivel`). */
export function RetroAlunoEntrada() {
  const noAr = retroNoAr()
  const { data } = useQuery({
    queryKey: ['aluno-retro', retroAno()],
    queryFn: retroApi.aluno,
    enabled: noAr,
    staleTime: 30 * 60_000,
    retry: false,
  })
  const [aberto, setAberto] = useState(false)
  const slides = useMemo(() => (data ? slidesAluno(data) : []), [data])
  if (!noAr || !data?.disponivel) return null
  return (
    <>
      <RetroBanner ano={data.ano}
        titulo={`Seu ${data.ano} chegou! 🎉`}
        subtitulo={`${data.nome ? `${data.nome}, ` : ''}${fmtInt(data.dias_treinados)} dias de treino ✨`}
        onAbrir={() => { precarregarIlustracoes(ILUSTRACOES_ALUNO); setAberto(true) }} />
      {aberto && <RetroStories slides={slides} onClose={() => setAberto(false)} />}
    </>
  )
}
