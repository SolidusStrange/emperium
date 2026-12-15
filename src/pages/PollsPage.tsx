import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, Download, ListChecks, Lock, Plus, Trophy, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  createPoll, loadPollBoard, pollsAvailable, pollWinners, savePollVote, updatePollRound,
  type MemberPoll, type PollBoard, type PollRoundAction,
} from '../services/pollService'
import './PollsPage.css'

export function PollsLink({ isAdmin }: { isAdmin: boolean }) {
  const [available, setAvailable] = useState(false)

  useEffect(() => {
    if (isAdmin) return
    let active = true
    const refresh = async () => {
      const enabled = await pollsAvailable().catch(() => false)
      if (active) setAvailable(enabled)
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 20_000)
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [isAdmin])

  if (!available && !isAdmin) return null
  return <Link to="/votaciones" className="primary-button button-link">Votaciones</Link>
}

function NewPollForm({ busy, onCancel, onCreate }: {
  busy: boolean
  onCancel: () => void
  onCreate: (title: string, options: string[], multiple: boolean) => void
}) {
  const nextKey = useRef(2)
  const [title, setTitle] = useState('')
  const [options, setOptions] = useState([{ key: 0, label: '' }, { key: 1, label: '' }])
  const [multiple, setMultiple] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onCreate(title, options.map(option => option.label), multiple)
  }

  return (
    <form className="poll-form" onSubmit={submit}>
      <h2>Nueva postulación</h2>
      <label className="poll-field">Título
        <input required maxLength={120} value={title} onChange={event => setTitle(event.target.value)}
          placeholder="El mejor compañero" />
      </label>
      <label className="poll-field">Modalidad de voto
        <select value={multiple ? 'multiple' : 'single'} onChange={event => setMultiple(event.target.value === 'multiple')}>
          <option value="single">Una opción por persona</option>
          <option value="multiple">Varias opciones por persona</option>
        </select>
      </label>
      <fieldset className="poll-options">
        <legend>Opciones</legend>
        {options.map((option, index) => (
          <div className="poll-option-field" key={option.key}>
            <input aria-label={`Opción ${index + 1}`} placeholder={`Opción ${index + 1}`} required
              maxLength={100} value={option.label}
              onChange={event => setOptions(options.map(item =>
                item.key === option.key ? { ...item, label: event.target.value } : item))} />
            {options.length > 2 && (
              <button type="button" className="poll-button" aria-label={`Quitar opción ${index + 1}`}
                onClick={() => setOptions(options.filter(item => item.key !== option.key))}><X size={16} /></button>
            )}
          </div>
        ))}
        <button type="button" className="poll-button" disabled={options.length >= 20}
          onClick={() => setOptions([...options, { key: nextKey.current++, label: '' }])}>
          <Plus size={16} /> Agregar opción
        </button>
      </fieldset>
      <div className="poll-actions">
        <button type="submit" className="poll-button poll-primary" disabled={busy}>Publicar postulación</button>
        <button type="button" className="poll-button" disabled={busy} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  )
}

function PollBallot({ poll, open, busy, onVote }: {
  poll: MemberPoll; open: boolean; busy: boolean; onVote: (optionIds: string[]) => Promise<boolean>
}) {
  const [draft, setDraft] = useState<string[] | null>(null)
  const selection = draft ?? poll.myOptions
  const changed = selection.length !== poll.myOptions.length || selection.some(id => !poll.myOptions.includes(id))

  return (
    <form className="poll-form" onSubmit={event => {
      event.preventDefault()
      void onVote(selection).then(saved => { if (saved) setDraft(null) })
    }}>
      <fieldset className="poll-options" disabled={!open || busy}>
        <legend>{poll.allowMultiple ? 'Puedes elegir varias opciones' : 'Elige una opción'}</legend>
        {poll.options.map(option => (
          <label className="poll-choice" key={option.id}>
            <input type={poll.allowMultiple ? 'checkbox' : 'radio'} name={poll.id}
              checked={selection.includes(option.id)}
              onChange={event => setDraft(poll.allowMultiple
                ? (event.target.checked ? [...selection, option.id] : selection.filter(id => id !== option.id))
                : [option.id])} />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
      {open && (
        <div className="poll-actions">
          <button className="poll-button poll-primary" disabled={!changed || busy}>Guardar voto</button>
          {selection.length > 0 && (
            <button className="poll-button" type="button" disabled={busy} onClick={() => setDraft([])}>Limpiar selección</button>
          )}
        </div>
      )}
      {poll.myOptions.length > 0 && <p className="poll-muted">Tu voto está registrado.</p>}
    </form>
  )
}

function PollResults({ poll }: { poll: MemberPoll }) {
  const winners = pollWinners(poll)
  const total = poll.options.reduce((sum, option) => sum + (option.votes ?? 0), 0)
  return (
    <>
      <div className="poll-winner">
        <Trophy size={20} aria-hidden="true" />
        <div>
          <strong>{winners.length > 1 ? 'Empate' : winners.length === 1 ? 'Opción ganadora' : 'Sin votos'}</strong>
          {winners.length > 0 && <p>{winners.map(option => option.label).join(' · ')}</p>}
        </div>
      </div>
      <table className="poll-results">
        <thead><tr><th scope="col">Opción</th><th scope="col">Votos</th></tr></thead>
        <tbody>
          {[...poll.options].sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0)).map(option => (
            <tr key={option.id}><th scope="row">{option.label}</th><td>{option.votes ?? 0}</td></tr>
          ))}
        </tbody>
        <tfoot><tr><th scope="row">Total de votos</th><td>{total}</td></tr></tfoot>
      </table>
    </>
  )
}

export default function PollsPage({ isAdmin }: { isAdmin: boolean }) {
  const [board, setBoard] = useState<PollBoard | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const readVersion = useRef({ latest: 0 })
  const refresh = useCallback(async () => {
    const reads = readVersion.current
    const request = ++reads.latest
    try {
      const data = await loadPollBoard()
      if (request === reads.latest) {
        setBoard(data)
        setLoadError('')
      }
    } catch (reason) {
      if (request === reads.latest) setLoadError(reason instanceof Error ? reason.message : 'No se pudo cargar la votación.')
    }
  }, [])

  useEffect(() => {
    const reads = readVersion.current
    const initial = window.setTimeout(() => void refresh(), 0)
    const timer = window.setInterval(() => void refresh(), 15_000)
    window.addEventListener('focus', refresh)
    return () => {
      ++reads.latest
      window.clearTimeout(initial)
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])

  async function run(task: () => Promise<void>, success = '', reload = true) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await task()
      if (reload) await refresh()
      setNotice(success)
      return true
    } catch (reason) {
      if (reload) await refresh()
      setError(reason instanceof Error ? reason.message : 'No se pudo completar la acción.')
      return false
    } finally {
      setBusy(false)
    }
  }

  const open = Boolean(board?.enabled && board.roundId && !board.closedAt)
  const selected = board?.polls.find(poll => poll.id === selectedId) ?? board?.polls[0]

  function manage(action: PollRoundAction) {
    if (!board) return
    if (action === 'close' && !window.confirm('¿Cerrar la votación y publicar los resultados de todas las postulaciones?')) return
    if (action === 'new' && !window.confirm('¿Iniciar una nueva ronda? La página pasará a mostrar las nuevas postulaciones.')) return
    void run(async () => {
      await updatePollRound(action, board.roundId)
      setCreating(false)
    })
  }

  return (
    <main className="poll-page">
      <Link to="/" className="poll-back"><ArrowLeft size={16} /> Volver al inicio</Link>
      <header className="poll-header">
        <div>
          <h1>Votaciones</h1>
          {board && <p className="poll-muted">{board.enabled
            ? (board.closedAt ? 'Resultados publicados' : 'Votación abierta')
            : 'Sección deshabilitada'}</p>}
        </div>
        {board && (isAdmin || board.enabled) && (
          <div className="poll-actions">
            <button type="button" className="poll-button" disabled={busy || !board.closedAt || !board.polls.length}
              title={board.closedAt ? undefined : 'Disponible después del cierre'}
              onClick={() => void run(async () => {
                const { exportPollResults } = await import('../services/pollExport')
                await exportPollResults(board)
              }, '', false)}><Download size={16} /> Exportar a Excel</button>
            {isAdmin && (
              <>
                <button type="button" className="poll-button" disabled={busy}
                  onClick={() => manage(board.enabled ? 'disable' : 'enable')}>
                  {board.enabled ? 'Deshabilitar votaciones' : 'Habilitar votaciones'}
                </button>
                {open && <button type="button" className="poll-button poll-danger" disabled={busy} onClick={() => manage('close')}>
                  <Lock size={16} /> Cerrar votación
                </button>}
                {board.closedAt && <button type="button" className="poll-button poll-primary" disabled={busy} onClick={() => manage('new')}>
                  Nueva ronda
                </button>}
              </>
            )}
          </div>
        )}
      </header>
      {(error || loadError) && <p className="poll-error" role="alert">{error || loadError}</p>}
      {notice && <p className="poll-notice" role="status">{notice}</p>}
      {!board && !loadError && <p className="poll-muted" role="status">Cargando votaciones…</p>}
      {board && !board.enabled && !isAdmin && (
        <section className="poll-panel"><p>Las votaciones no están disponibles en este momento.</p></section>
      )}
      {board && (board.enabled || isAdmin) && (
        <div className="poll-layout">
          <aside className="poll-panel poll-sidebar" aria-label="Postulaciones">
            <h2><ListChecks size={18} /> Postulaciones</h2>
            {open && <button type="button" className="poll-button poll-primary" disabled={busy} onClick={() => setCreating(true)}>
              <Plus size={16} /> Nueva postulación
            </button>}
            {board.polls.length === 0 && <p className="poll-muted">Aún no hay postulaciones.</p>}
            <ul>
              {board.polls.map(poll => (
                <li key={poll.id}>
                  <button type="button" className="poll-item" aria-pressed={!creating && selected?.id === poll.id}
                    onClick={() => { setSelectedId(poll.id); setCreating(false) }}>{poll.title}</button>
                </li>
              ))}
            </ul>
          </aside>
          <section className="poll-panel poll-detail" aria-label="Detalle de la postulación">
            {creating && open && board.roundId ? (
              <NewPollForm busy={busy} onCancel={() => setCreating(false)}
                onCreate={(title, options, multiple) => {
                  const roundId = board.roundId
                  if (!roundId) return
                  void run(async () => {
                    setSelectedId(await createPoll(roundId, title, options, multiple))
                    setCreating(false)
                  })
                }} />
            ) : selected ? (
              <>
                <h2>{selected.title}</h2>
                {board.closedAt
                  ? <PollResults poll={selected} />
                  : <PollBallot key={selected.id} poll={selected} open={open} busy={busy}
                    onVote={options => run(() => savePollVote(selected.id, options), options.length ? 'Voto guardado.' : 'Voto retirado.')} />}
              </>
            ) : (
              <p className="poll-muted">{open ? 'Crea una postulación para empezar a votar.' : 'No hay postulaciones para mostrar.'}</p>
            )}
          </section>
        </div>
      )}
    </main>
  )
}
