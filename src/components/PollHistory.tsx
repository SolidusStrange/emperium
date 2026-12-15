import { useEffect, useState } from 'react'
import { loadPollHistory, type MemberPoll, type PollEdit } from '../services/pollService'

const formatDate = new Intl.DateTimeFormat('es-CL', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Santiago',
})

function HistoryEntries({ pollId }: { pollId: string }) {
  const [edits, setEdits] = useState<PollEdit[]>()
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void loadPollHistory(pollId).then(
      data => { if (active) setEdits(data) },
      reason => { if (active) setError(reason instanceof Error ? reason.message : 'No se pudo cargar el historial.') },
    )
    return () => { active = false }
  }, [pollId])

  if (error) return <p className="poll-error" role="alert">{error}</p>
  if (!edits) return <p className="poll-muted" role="status">Cargando historial…</p>
  if (!edits.length) return <p className="poll-muted">Aún no hay cambios registrados.</p>

  return (
    <ol className="poll-history-entries">
      {edits.map(edit => (
        <li key={edit.revision}>
          <strong>{edit.editor}</strong>
          {' · '}
          <time dateTime={edit.at}>{formatDate.format(new Date(edit.at))}</time>
          <ul>{edit.changes.map((change, index) => <li key={index}>{change}</li>)}</ul>
        </li>
      ))}
    </ol>
  )
}

export default function PollHistory({ poll }: { poll: MemberPoll }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="poll-history">
      {poll.lastEdit && (
        <p className="poll-muted">
          Editado por <strong>{poll.lastEdit.editor}</strong>
          {' · '}
          <time dateTime={poll.lastEdit.at}>{formatDate.format(new Date(poll.lastEdit.at))}</time>
        </p>
      )}
      <details onToggle={event => setOpen(event.currentTarget.open)}>
        <summary>Historial de cambios</summary>
        {open && <HistoryEntries key={poll.revision} pollId={poll.id} />}
      </details>
    </div>
  )
}
