import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Download, ExternalLink, ListChecks, Lock, Pencil, Plus, Trophy } from 'lucide-react'
import { Link } from 'react-router-dom'
import PollEditorForm from '../components/PollEditorForm'
import PollHistory from '../components/PollHistory'
import {
  deletePoll, loadPollBoard, pollsAvailable, pollWinners, savePoll, savePollVote, updatePollRound,
  type MemberPoll, type PollBoard, type PollInput, type PollRoundAction,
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

function PollLink({ url, label }: { url: string | null; label: string }) {
  if (!url) return null
  let link: URL
  try {
    link = new URL(url)
  } catch {
    return null
  }
  if (link.protocol !== 'https:' && link.protocol !== 'http:') return null
  return (
    <a className="poll-external" href={link.href} target="_blank" rel="noopener noreferrer"
      aria-label={label}><ExternalLink size={15} aria-hidden="true" /> Abrir enlace</a>
  )
}

function PollBallot({ poll, open, busy, onVote }: {
  poll: MemberPoll; open: boolean; busy: boolean; onVote: (optionIds: string[]) => Promise<boolean>
}) {
  const [draft, setDraft] = useState<string[] | null>(null)
  const selection = draft ?? poll.myOptions
  const changed = selection.length !== poll.myOptions.length || selection.some(id => !poll.myOptions.includes(id))
  if (poll.options.length === 0) return <p className="poll-muted">Aún no hay opciones para votar.</p>

  return (
    <form className="poll-form" onSubmit={event => {
      event.preventDefault()
      void onVote(selection).then(saved => { if (saved) setDraft(null) })
    }}>
      <fieldset className="poll-options" disabled={!open || busy}>
        <legend>{poll.allowMultiple ? 'Puedes elegir varias opciones' : 'Elige una opción'}</legend>
        {poll.options.map(option => (
          <div className="poll-choice" key={option.id}>
            <label>
              <input type={poll.allowMultiple ? 'checkbox' : 'radio'} name={poll.id}
                checked={selection.includes(option.id)}
                onChange={event => setDraft(poll.allowMultiple
                  ? (event.target.checked ? [...selection, option.id] : selection.filter(id => id !== option.id))
                  : [option.id])} />
              <span>{option.label}</span>
            </label>
            <PollLink url={option.url} label={`Abrir enlace de ${option.label}`} />
          </div>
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
            <tr key={option.id}>
              <th scope="row">
                <span className="poll-result-option">{option.label}
                  <PollLink url={option.url} label={`Abrir enlace de ${option.label}`} />
                </span>
              </th>
              <td>{option.votes ?? 0}</td>
            </tr>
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
  const [editor, setEditor] = useState<'create' | 'edit' | null>(null)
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

  function submitPoll(input: PollInput) {
    const roundId = board?.roundId
    if (!roundId) return
    void run(async () => {
      setSelectedId(await savePoll(roundId, input))
      setEditor(null)
    }, input.id ? 'Cambios guardados.' : '')
  }

  function manage(action: PollRoundAction) {
    if (!board) return
    if (action === 'close' && !window.confirm('¿Cerrar la votación y publicar los resultados de todas las postulaciones?')) return
    if (action === 'new' && !window.confirm('¿Iniciar una nueva ronda? La página pasará a mostrar las nuevas postulaciones.')) return
    void run(async () => {
      await updatePollRound(action, board.roundId)
      setEditor(null)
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
            {open && <button type="button" className="poll-button poll-primary" disabled={busy} onClick={() => setEditor('create')}>
              <Plus size={16} /> Nueva postulación
            </button>}
            {board.polls.length === 0 && <p className="poll-muted">Aún no hay postulaciones.</p>}
            <ul>
              {board.polls.map(poll => (
                <li key={poll.id}>
                  <button type="button" className="poll-item" aria-pressed={editor !== 'create' && selected?.id === poll.id}
                    onClick={() => { setSelectedId(poll.id); setEditor(null) }}>{poll.title}</button>
                </li>
              ))}
            </ul>
          </aside>
          <section className="poll-panel poll-detail" aria-label="Detalle de la postulación">
            {editor && open && (editor === 'create' || selected) ? (
              <PollEditorForm key={editor === 'edit' ? selected?.id : board.roundId}
                poll={editor === 'edit' ? selected : undefined}
                busy={busy} onCancel={() => setEditor(null)} onSave={submitPoll}
                onDelete={(id, revision) => void run(async () => {
                  await deletePoll(id, revision)
                  setSelectedId(null)
                  setEditor(null)
                }, 'Postulación eliminada.')} />
            ) : selected ? (
              <>
                <div className="poll-detail-heading">
                  <h2>{selected.title}</h2>
                  {open && <button type="button" className="poll-button" disabled={busy} onClick={() => setEditor('edit')}>
                    <Pencil size={16} /> Editar postulación
                  </button>}
                </div>
                {board.closedAt
                  ? <PollResults poll={selected} />
                  : <PollBallot key={`${selected.id}-${selected.revision}`} poll={selected} open={open} busy={busy}
                    onVote={options => run(() => savePollVote(selected, options), options.length ? 'Voto guardado.' : 'Voto retirado.')} />}
                <PollHistory key={selected.id} poll={selected} />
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
