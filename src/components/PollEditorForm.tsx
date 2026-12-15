import { useRef, useState, type FormEvent } from 'react'
import { Plus, X } from 'lucide-react'
import type { MemberPoll, PollInput } from '../services/pollService'

export default function PollEditorForm({ poll, busy, onCancel, onSave }: {
  poll?: MemberPoll
  busy: boolean
  onCancel: () => void
  onSave: (input: PollInput) => void
}) {
  const [revision] = useState(poll?.revision ?? null)
  const [title, setTitle] = useState(poll?.title ?? '')
  const [url, setUrl] = useState(poll?.url ?? '')
  const [multiple, setMultiple] = useState(poll?.allowMultiple ?? false)
  const [options, setOptions] = useState(() => poll
    ? poll.options.map(({ id, label, url }, key) => ({ key, id: id as string | null, label, url: url ?? '' }))
    : [0, 1].map(key => ({ key, id: null, label: '', url: '' })))
  const nextKey = useRef(options.length)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSave({
      id: poll?.id ?? null, revision, title, url, multiple,
      options: options.map(({ id, label, url }) => ({ id, label, url })),
    })
  }

  return (
    <form className="poll-form" onSubmit={submit}>
      <h2>{poll ? 'Editar postulación' : 'Nueva postulación'}</h2>
      <label className="poll-field">Título
        <input required maxLength={120} value={title} onChange={event => setTitle(event.target.value)}
          placeholder="El mejor compañero" />
      </label>
      <label className="poll-field">Enlace de la postulación (opcional)
        <input type="url" maxLength={2000} value={url} onChange={event => setUrl(event.target.value)}
          placeholder="https://..." />
      </label>
      <label className="poll-field">Modalidad de voto
        <select value={multiple ? 'multiple' : 'single'} disabled={Boolean(poll)}
          onChange={event => setMultiple(event.target.value === 'multiple')}>
          <option value="single">Una opción por persona</option>
          <option value="multiple">Varias opciones por persona</option>
        </select>
      </label>
      <fieldset className="poll-options">
        <legend>Opciones</legend>
        {options.map((option, index) => (
          <div className="poll-option-field" key={option.key}>
            <label className="poll-field">Opción {index + 1}
              <input required maxLength={100} value={option.label}
                onChange={event => setOptions(options.map(item =>
                  item.key === option.key ? { ...item, label: event.target.value } : item))} />
            </label>
            <label className="poll-field">Enlace de la opción {index + 1} (opcional)
              <input type="url" maxLength={2000} value={option.url} placeholder="https://..."
                onChange={event => setOptions(options.map(item =>
                  item.key === option.key ? { ...item, url: event.target.value } : item))} />
            </label>
            {option.id === null && options.length > 2 && (
              <button type="button" className="poll-button" aria-label={`Quitar opción ${index + 1}`}
                onClick={() => setOptions(options.filter(item => item.key !== option.key))}><X size={16} /></button>
            )}
          </div>
        ))}
        <button type="button" className="poll-button" disabled={options.length >= 20}
          onClick={() => setOptions([...options, { key: nextKey.current++, id: null, label: '', url: '' }])}>
          <Plus size={16} /> Agregar opción
        </button>
      </fieldset>
      <div className="poll-actions">
        <button type="submit" className="poll-button poll-primary" disabled={busy}>
          {poll ? 'Guardar cambios' : 'Publicar postulación'}
        </button>
        <button type="button" className="poll-button" disabled={busy} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  )
}
