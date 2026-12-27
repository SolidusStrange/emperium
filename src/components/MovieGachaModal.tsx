import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Bell, CalendarCheck2, Dice5, Trophy, X } from 'lucide-react'
import { MemberAvatar } from './MemberIdentity'
import MovieGachaCarousel from './MovieGachaCarousel'
import { isoToSantiagoDateAndTime, santiagoDateTimeToIso } from '../lib/eventHelpers'
import type { ProposalAuthor } from '../types/calendar'
import {
  loadMovieGacha, loadMovieGachaCard, notifyMovieGacha, playMovieGacha, startMovieGacha,
  type MovieGachaBoard, type MovieGachaCardDetails, type MovieGachaNotice,
} from '../services/movieGachaService'

const formatDate = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago', dateStyle: 'full', timeStyle: 'short',
})
const errorText = (error: unknown) => error instanceof Error ? error.message : 'No se pudo actualizar el gacha.'

export default function MovieGachaModal({
  linkedRound, today, userId, isAdmin, members, onClose, onFinished, onShowWinner,
}: {
  linkedRound: string | null
  today: string
  userId: string
  isAdmin: boolean
  members: ReadonlyMap<string, ProposalAuthor>
  onClose: () => void
  onFinished: () => void
  onShowWinner: (eventId: string, startsAt: string) => void
}) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [board, setBoard] = useState<MovieGachaBoard | null>(null)
  const [roundId, setRoundId] = useState(linkedRound)
  const [newRound, setNewRound] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [warning, setWarning] = useState('')
  const [draw, setDraw] = useState<{ roundId: string; movieId: string | null; spinning: boolean }>()
  const [loadedCard, setLoadedCard] = useState<{ id: string; movie: MovieGachaCardDetails | null }>()
  const [suggested] = useState(() => isoToSantiagoDateAndTime(new Date(Date.now() + 30 * 60_000).toISOString()))
  const round = board?.round
  const myDraw = round?.results.find((movie) => movie.is_mine)
  const drawCount = round?.results.reduce((total, movie) => total + movie.draw_count, 0) ?? 0
  const openRound = round?.status === 'open'
  const currentDraw = draw?.roundId === round?.id ? draw : undefined
  const spinning = currentDraw?.spinning ?? false
  const ownMovieId = currentDraw?.movieId ?? myDraw?.id
  const cardId = openRound || spinning ? ownMovieId : round?.winner_id ?? ownMovieId
  const cardCount = Math.min(5, Math.max(1, round?.results.length ?? 0))
  const slotIds = round?.results.map(({ id }) => id).sort() ?? []
  const selectedIndex = cardId ? Math.max(0, slotIds.indexOf(cardId)) % cardCount : null
  const cardTitle = round?.results.find(({ id }) => id === cardId)?.title ?? round?.winner_title ?? 'Película sorteada'
  const movie = cardId ? (loadedCard?.id === cardId && loadedCard.movie || {
    title: cardTitle, description: null, coverUrl: null,
  }) : null

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  useEffect(() => {
    if (busy || spinning) return
    let active = true
    let timer = 0
    async function refresh() {
      try {
        const data = await loadMovieGacha(roundId)
        if (active) setBoard(data)
      } catch (failure) {
        if (active) setError(errorText(failure))
      } finally {
        if (active) timer = window.setTimeout(() => void refresh(), 5000)
      }
    }
    void refresh()
    return () => { active = false; window.clearTimeout(timer) }
  }, [busy, spinning, roundId])

  useEffect(() => {
    if (!cardId) return
    let active = true
    void loadMovieGachaCard(cardId).then((details) => {
      if (active) setLoadedCard({ id: cardId, movie: details })
    }).catch(() => {})
    return () => { active = false }
  }, [cardId])

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    setWarning('')
    try { await action() } catch (failure) { setError(errorText(failure)) } finally { setBusy(false) }
  }

  async function notify(id: string, kind: MovieGachaNotice) {
    try { await notifyMovieGacha(id, kind) } catch (failure) { setWarning(errorText(failure)) }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void run(async () => {
      const start = santiagoDateTimeToIso(String(form.get('date')), String(form.get('time')))
      if (Date.parse(start) <= Date.now()) throw new Error('Elige una fecha y hora futuras.')
      const id = await startMovieGacha(start, Number(form.get('duration')))
      setRoundId(id)
      setNewRound(false)
      await Promise.all([loadMovieGacha(id).then(setBoard), notify(id, 'opened')])
    })
  }

  function finish(id: string) {
    setConfirming(false)
    void run(async () => {
      const winner = await playMovieGacha(id, true)
      onFinished()
      await notify(id, winner ? 'finished' : 'failed')
    })
  }

  function drawMovie(id: string) {
    if (busy || spinning || ownMovieId) return
    setRoundId(id)
    setDraw({ roundId: id, movieId: null, spinning: true })
    void run(async () => {
      try {
        const movieId = await playMovieGacha(id)
        if (!movieId) throw new Error('No se pudo obtener tu película. Revisa el resultado del gacha.')
        setDraw({ roundId: id, movieId, spinning: true })
      } catch (failure) {
        setDraw(undefined)
        throw failure
      }
    })
  }

  const showForm = board && !openRound && ((!round && !roundId) || newRound)
  function showLatest() {
    setBoard(null)
    setNewRound(false)
    setRoundId(null)
  }

  return (
    <dialog className="agenda-modal agenda-movie-gacha" aria-labelledby={titleId} ref={dialog}
      onCancel={(event) => { event.preventDefault(); if (!busy && !spinning) onClose() }}>
      <header className="agenda-modal__header">
        <div><h2 id={titleId}><Dice5 size={21} /> Película al azar</h2>
          {round && !showForm && <p>{formatDate.format(new Date(round.starts_at))} · Santiago</p>}</div>
        <button type="button" className="agenda-icon-button" aria-label="Cerrar" disabled={busy || spinning} onClick={onClose}><X size={18} /></button>
      </header>
      {!board && !error && <p role="status">Cargando gacha…</p>}
      {board && roundId && !round && <div>
        <p>Este gacha ya no está disponible.</p>
        <button type="button" className="agenda-secondary-button" onClick={showLatest}>Ver gacha actual</button>
      </div>}
      {error && <p role="alert" className="agenda-inline-message agenda-inline-message--error">{error}</p>}
      {warning && <p role="status" className="agenda-inline-message">{warning}</p>}
      {showForm && (board.can_start ? (
        <form className="agenda-modal__form" onSubmit={create}>
          <p>Elige cuándo quieren ver la película. Se sorteará un grupo de hasta 5 películas pendientes para todos.</p>
          <div className="agenda-modal__field">
            <label htmlFor={titleId + '-date'}>Fecha</label>
            <input id={titleId + '-date'} name="date" type="date" min={today} defaultValue={suggested.date} required disabled={busy} />
          </div>
          <div className="agenda-time-fields">
            <div className="agenda-modal__field">
              <label htmlFor={titleId + '-time'}>Hora (Santiago)</label>
              <input id={titleId + '-time'} name="time" type="time" defaultValue={suggested.time} required disabled={busy} />
            </div>
            <div className="agenda-modal__field">
              <label htmlFor={titleId + '-duration'}>Duración (minutos)</label>
              <input id={titleId + '-duration'} name="duration" type="number" min="15" max="720" defaultValue="120" required disabled={busy} />
            </div>
          </div>
          <footer className="agenda-modal__actions">
            {round && <button type="button" className="agenda-secondary-button" disabled={busy} onClick={() => setNewRound(false)}>Ver resultado</button>}
            <button type="submit" className="agenda-gacha-button" disabled={busy}><Bell size={16} /> Abrir gacha y avisar</button>
          </footer>
        </form>
      ) : <p>No hay películas pendientes para sortear.</p>)}
      {round && !showForm && (
        <div className="agenda-modal__form">
          {openRound && <p>{round.host_name ? 'Propuso ' + round.host_name + '. ' : ''}Cada miembro tiene un tiro.</p>}
          {(openRound || cardId || spinning) && <MovieGachaCarousel key={round.id} count={cardCount}
            selectedIndex={selectedIndex} movie={movie} spinning={spinning}
            onReveal={() => setDraw((turn) => turn ? { ...turn, spinning: false } : turn)} />}
          <div className="agenda-gacha-result">
            <div className="agenda-gacha-result__status" role="status">
              {spinning ? <span>Sorteando tu película…</span> : <>
                {round.status === 'finished' && <><Trophy size={20} /><strong>Ganó {round.winner_title}</strong></>}
                {round.status === 'failed' && <strong>Gacha inconcluso. No hubo película ganadora.</strong>}
                {openRound && (ownMovieId ? <><Dice5 size={20} /><strong>Te salió {movie?.title ?? cardTitle}</strong></>
                  : <span>Pulsa el dado para conocer tu película.</span>)}
              </>}
            </div>
            {openRound && (!ownMovieId || spinning) && !confirming && <button type="button" className="agenda-gacha-button"
              disabled={busy || spinning || !round.results.some((movie) => movie.eligible)}
              onClick={() => drawMovie(round.id)}><Dice5 size={17} /> {spinning ? 'Girando…' : 'Tirar gacha'}</button>}
          </div>
          {!spinning && movie?.description && <details className="movie-gacha-synopsis">
            <summary>Leer sinopsis completa</summary><p>{movie.description}</p>
          </details>}
          <section aria-label="Resultados del gacha" hidden={spinning}>
            <h3>Resultados · {drawCount} {drawCount === 1 ? 'tiro' : 'tiros'}</h3>
            <ul className="agenda-gacha-results">
              {round.results.map((movie) => (
                <li key={movie.id} className={movie.id === round.winner_id ? 'is-winner' : undefined}>
                  <span>{movie.title}{movie.is_mine && <small>Tu tiro</small>}
                    {openRound && !movie.eligible && <small>Ya no está pendiente</small>}</span>
                  <div className="agenda-gacha-results__draws">
                    {movie.member_ids.map((id) => {
                      const member = members.get(id)
                      return member && <span key={id} role="img" aria-label={member.display_name} title={member.display_name}>
                        <MemberAvatar member={member} size="small" />
                      </span>
                    })}
                    <strong aria-label={movie.draw_count + ' tiros'}>{movie.draw_count}</strong>
                  </div>
                </li>
              ))}
            </ul>
          </section>
          {openRound && confirming && <p role="status">Se cerrará con los tiros recibidos. Si hay empate se sorteará entre las primeras. Si no hay resultados válidos, quedará inconcluso.</p>}
          <footer className="agenda-modal__actions" inert={spinning}>
            {openRound && (confirming ? <>
              <button type="button" className="agenda-secondary-button" disabled={busy} onClick={() => setConfirming(false)}>Volver</button>
              <button type="button" className="agenda-primary-button" disabled={busy} onClick={() => finish(round.id)}>Confirmar cierre</button>
            </> : <button type="button" className="agenda-secondary-button" disabled={busy} onClick={() => setConfirming(true)}>Finalizar gacha</button>)}
            {!confirming && openRound && !round.opening_sent && (round.created_by === userId || isAdmin) &&
              <button type="button" className="agenda-secondary-button" disabled={busy} onClick={() => void run(() => notify(round.id, 'opened'))}>
                <Bell size={15} /> Avisar en Discord</button>}
            {!openRound && !round.result_sent &&
              <button type="button" className="agenda-secondary-button" disabled={busy}
                onClick={() => void run(() => notify(round.id, round.status === 'finished' ? 'finished' : 'failed'))}>
                <Bell size={15} /> Avisar en Discord</button>}
            {!openRound && linkedRound === roundId && roundId && <button type="button" className="agenda-secondary-button"
              disabled={busy} onClick={showLatest}>Ver gacha actual</button>}
            {!openRound && board.can_start && (!linkedRound || roundId !== linkedRound) &&
              <button type="button" className="agenda-secondary-button" disabled={busy} onClick={() => setNewRound(true)}>Nuevo gacha</button>}
            {round.winner_id && <button type="button" className="agenda-gacha-button" disabled={busy}
              onClick={() => round.winner_id && onShowWinner(round.winner_id, round.starts_at)}>
              <CalendarCheck2 size={16} /> Ver en el calendario</button>}
          </footer>
        </div>
      )}
    </dialog>
  )
}
