import { ArrowRight, Check, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function MuseSection() {
  return (
    <section id="muse" className="cp-section cp-soft">
      <div className="cp-container cp-split">
        <div>
          <p className="cp-eyebrow">Novo: conexão com o Muse</p>
          <h2 className="cp-heading">
            O Muse acompanha.
            <br />
            Você decide o treino.
          </h2>
          <p className="cp-subtitle">
            Conecte o assistente da Meta ao CoachPilot e combine uma rotina. Na
            hora marcada, ele consulta seus alunos e avisa o que precisa da sua
            atenção.
          </p>
          <ul className="cp-check-list cp-muse-list">
            <li>
              <Check /> Treinos vencidos ou perto de vencer
            </li>
            <li>
              <Check /> Alunos que pararam de treinar
            </li>
            <li>
              <Check /> Relatos de dor e cargas que não evoluem
            </li>
            <li>
              <Check /> Proposta de novo treino para você revisar e aprovar
            </li>
          </ul>
          <div className="cp-actions">
            <Link className="cp-button" to="/signup">
              Começar grátis <ArrowRight size={16} />
            </Link>
            <a
              className="cp-text-link cp-muse-link"
              href="/blog/prompts-muse-para-personal-trainer"
            >
              Ver os prompts para copiar <ArrowRight size={15} />
            </a>
          </div>
          <p className="cp-caption cp-muse-caption">
            Conexão incluída nos planos grátis e Gestão Pro. O uso do Muse segue
            as condições da Meta.
          </p>
        </div>
        <div className="cp-chat">
          <div className="cp-chat-top">
            <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Sparkles size={15} color="#77e4bb" /> CoachPilot + Muse
            </span>
            <span>Segunda, 7h</span>
          </div>
          <div className="cp-chat-body">
            <div className="cp-chat-bubble">
              Toda segunda, às 7h, confira meus alunos e me diga quem precisa de
              atenção.
            </div>
            <div className="cp-chat-reply">
              <strong>
                <Sparkles size={15} /> Três alunos pedem atenção hoje.
              </strong>
              <div className="cp-chat-data">
                <div>
                  <span>Marina</span>
                  <b>Treino vence na sexta</b>
                </div>
                <div>
                  <span>Rafael</span>
                  <b>Relatou dor no ombro</b>
                </div>
                <div>
                  <span>Carla</span>
                  <b>12 dias sem treinar</b>
                </div>
              </div>
              Quer que eu prepare a proposta do novo treino da Marina?
            </div>
            <p className="cp-caption">
              Conversa e dados ilustrativos. A prescrição é sempre sua.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
