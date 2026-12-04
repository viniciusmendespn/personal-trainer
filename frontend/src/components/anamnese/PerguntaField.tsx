import { Input } from '../ui'

/** Campo de uma pergunta da ficha de saúde (anamnese). Usado no app do aluno e no
 *  auto-cadastro legado. */
export function PerguntaField({
  pergunta, value, onChange,
}: {
  pergunta: { key: string; label: string; type: string; options?: string[]; required: boolean; placeholder?: string }
  value: unknown
  onChange: (v: unknown) => void
}) {
  const strVal = value == null ? '' : String(value)

  if (pergunta.type === 'BOOL') {
    return (
      <div>
        <p className="text-xs font-medium text-text-secondary mb-1.5">{pergunta.label}{pergunta.required ? ' *' : ''}</p>
        <div className="flex gap-3">
          {['Sim', 'Não'].map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => onChange(opt === 'Sim')}
              className={`px-4 py-2 text-sm rounded-lg border transition ${
                (opt === 'Sim' && value === true) || (opt === 'Não' && value === false)
                  ? 'bg-accent text-white border-accent'
                  : 'border-border text-text-secondary hover:border-border-strong'
              }`}
            >{opt}</button>
          ))}
        </div>
      </div>
    )
  }

  if (pergunta.type === 'SELECT' && pergunta.options?.length) {
    return (
      <div>
        <p className="text-xs font-medium text-text-secondary mb-1.5">{pergunta.label}{pergunta.required ? ' *' : ''}</p>
        <select
          value={strVal}
          onChange={(e) => onChange(e.target.value)}
          required={pergunta.required}
          className="w-full px-3 py-2 rounded-xl border border-border bg-surface text-text text-sm focus:outline-none focus:ring-2 focus:ring-accent/40"
        >
          <option value="">Selecione…</option>
          {pergunta.options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
    )
  }

  return (
    <Input
      label={`${pergunta.label}${pergunta.required ? ' *' : ''}`}
      value={strVal}
      onChange={(e) => onChange(e.target.value)}
      placeholder={pergunta.placeholder}
      type={pergunta.type === 'NUMBER' ? 'number' : pergunta.type === 'DATE' ? 'date' : 'text'}
      required={pergunta.required}
    />
  )
}
