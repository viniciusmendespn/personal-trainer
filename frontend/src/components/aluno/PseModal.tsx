import { useState, type CSSProperties } from 'react'
import { Button, Modal } from '../ui'

/** Legenda por faixa de PSE (escala CR10 de Borg simplificada). */
function pseLabel(v: number): string {
  if (v <= 0) return 'Repouso'
  if (v <= 2) return 'Muito leve'
  if (v <= 3) return 'Leve'
  if (v <= 5) return 'Moderado'
  if (v <= 7) return 'Puxado'
  if (v <= 9) return 'Muito puxado'
  return 'Máximo esforço'
}

/**
 * Modal de PSE (Percepção Subjetiva de Esforço) por exercício. Aparece ao registrar
 * um exercício de trabalho — força o aluno a informar o esforço (slider 0-10) ou marcar
 * "não sei dizer". Essa nota ajuda o personal a decidir se aumenta a carga.
 * onConfirm recebe o valor 0-10, ou undefined quando o aluno escolheu "não sei dizer".
 */
export function PseModal({ exercicioNome, submitting, onConfirm, onClose }: {
  exercicioNome: string
  submitting?: boolean
  onConfirm: (pse: number | undefined) => void
  onClose: () => void
}) {
  const [valor, setValor] = useState(5)
  const [touched, setTouched] = useState(false)
  const [naoSei, setNaoSei] = useState(false)

  const podeConfirmar = (touched || naoSei) && !submitting

  return (
    <Modal open onClose={onClose} title="Como foi o esforço?">
      <div className="space-y-5">
        <p className="text-sm text-text-secondary">
          Quão puxado foi <span className="font-medium text-text">{exercicioNome}</span>?
          Isso ajuda seu personal a ajustar a carga.
        </p>

        <div className={`space-y-3 transition-opacity ${naoSei ? 'opacity-40 pointer-events-none' : ''}`}>
          <div className="flex items-end justify-center gap-2">
            <span className="font-display text-4xl font-semibold text-energy tabular-nums">
              {touched ? valor : '–'}
            </span>
            <span className="text-sm text-text-muted mb-1.5">/ 10</span>
          </div>
          <p className="text-center text-sm font-medium text-text-secondary min-h-[1.25rem]">
            {touched ? pseLabel(valor) : 'Arraste ou toque em um número'}
          </p>
          <input
            type="range"
            min={0}
            max={10}
            step={1}
            value={valor}
            disabled={naoSei}
            onChange={(e) => { setValor(Number(e.target.value)); setTouched(true) }}
            // Tocar exatamente no 5 (posição inicial) não dispara onChange
            onPointerDown={() => setTouched(true)}
            aria-label="Percepção de esforço de 0 a 10"
            aria-valuetext={touched ? `${valor}, ${pseLabel(valor)}` : 'Não informado'}
            className="slider-esforco"
            style={{ '--pct': `${valor * 10}%` } as CSSProperties}
          />
          {/* Alternativa ao arraste: há aparelhos em que a bolinha não responde bem ao dedo. */}
          <div className="grid grid-cols-11" role="group" aria-label="Escolher esforço tocando no número">
            {Array.from({ length: 11 }, (_, n) => (
              <button
                key={n}
                type="button"
                disabled={naoSei}
                aria-pressed={touched && valor === n}
                onClick={() => { setValor(n); setTouched(true) }}
                className={`h-11 rounded-lg text-sm tabular-nums transition-colors ${
                  touched && valor === n ? 'bg-energy/15 font-semibold text-energy' : 'text-text-secondary'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
          <div className="flex justify-between text-xs text-text-muted px-0.5">
            <span>0 · leve</span>
            <span>10 · máximo</span>
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm text-text-secondary cursor-pointer select-none">
          <input
            type="checkbox"
            checked={naoSei}
            onChange={(e) => setNaoSei(e.target.checked)}
            style={{ accentColor: 'var(--color-energy)' }}
          />
          Não sei dizer
        </label>

        <Button
          variant="energy"
          className="w-full"
          disabled={!podeConfirmar}
          onClick={() => onConfirm(naoSei ? undefined : valor)}
        >
          {submitting ? 'Registrando…' : 'Registrar'}
        </Button>
      </div>
    </Modal>
  )
}
