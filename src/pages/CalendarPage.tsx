/*
 * Página principal del calendario compartido.
 * Gestiona navegación, filtros, disponibilidad propia, coincidencias horarias
 * y renderizado de eventos. Las operaciones de base de datos viven en calendarService.ts.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { Temporal } from 'temporal-polyfill'
import { Link, Navigate, useLocation } from 'react-router-dom'
import FullCalendar from '@fullcalendar/react'
import classicTheme from '@fullcalendar/react/themes/classic'
import spanishLocale from '@fullcalendar/react/locales/es'
import dayGridPlugin from '@fullcalendar/react/daygrid'
import timeGridPlugin from '@fullcalendar/react/timegrid'
import interactionPlugin, { Draggable } from '@fullcalendar/react/interaction'
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Dice5,
  Layers3,
  Mailbox,
  UserRound,
  Plus,
  RefreshCw,
  Star,
  ThumbsUp,
  Trash2,
  Users,
  X,
} from 'lucide-react'

import MemberIdentity, { MemberAvatar } from '../components/MemberIdentity'
import {
  CALENDAR_TIME_ZONE, DATE_VOTE_LABEL, EVENT_CATEGORY_OPTIONS, episodeLabel,
  santiagoDateTimeToIso, santiagoDay, santiagoDayStart,
} from '../lib/eventHelpers'
import GenreFilter from '../components/GenreFilter'
import { genreKey, genreOptions, matchesGenre } from '../lib/genres'
import Brand from '../components/Brand'
import CalendarCountdown from '../components/CalendarCountdown'
import ActivityRatingModal from '../components/ActivityRatingModal'
import BacklogEventCard from '../components/BacklogEventCard'
import CategoryIcon from '../components/CategoryIcon'
import CoordinationModal from '../components/CoordinationModal'
import MovieGachaModal from '../components/MovieGachaModal'
import MonthlyMember from '../components/MonthlyMember'
import PendingProposalList from '../components/PendingProposalList'
import ProposalModal from '../components/ProposalModal'
import ScheduleProposalModal from '../components/ScheduleProposalModal'
import ScheduledEventModal from '../components/ScheduledEventModal'
import SiteSuggestionModal from '../components/SiteSuggestionModal'
import { useAuth } from '../contexts/AuthContext'
import {
  createAvailabilitySlot,
  deleteAvailabilitySlot,
  loadCalendarData,
} from '../services/calendarService'
import { removeProposal, type CreatedProposalResult } from '../services/proposalService'
import type {
  AvailabilitySlot,
  BacklogEvent,
  CalendarData,
  CalendarMember,
  EventCategory,
  OpenVotingDate,
  ScheduledEvent,
} from '../types/calendar'
import '@fullcalendar/react/skeleton.css'
import '@fullcalendar/react/themes/classic/theme.css'
import './CalendarPage.css'

// Vistas disponibles en la barra superior.
type ViewMode = 'month' | 'week' | 'day'

type VisibleRange = {
  start: string
  end: string
}

type CalendarEventItem = {
  id: string
  title: string
  start: string
  end?: string
  allDay?: boolean
  interactive?: boolean
  backgroundColor: string
  borderColor: string
  textColor: string
  display: 'block'
  extendedProps: Record<string, unknown>
}

const LONG_DATE_FORMAT = new Intl.DateTimeFormat('es-CL', {
  weekday: 'long',
  timeZone: CALENDAR_TIME_ZONE,
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const MONTH_FORMAT = new Intl.DateTimeFormat('es-CL', {
  timeZone: CALENDAR_TIME_ZONE,
  month: 'long',
  year: 'numeric',
})
const TIME_FORMAT = new Intl.DateTimeFormat('es-CL', {
  timeZone: CALENDAR_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

// Limita la barra al día de inicio sin modificar el horario de la actividad.
function calendarDisplayEnd(startsAt: string, endsAt: string): string {
  const nextDay = santiagoDay(new Date(startsAt)).add({ days: 1 })
  const midnight = santiagoDayStart(nextDay)
  return Date.parse(endsAt) > Date.parse(midnight) ? midnight : endsAt
}

function dateKey(date: Date): string {
  return santiagoDay(date).toString()
}

function calendarDate(day: Temporal.PlainDate): Date {
  return new Date(santiagoDateTimeToIso(day.toString(), '12:00'))
}

// Presenta los horarios en formato de 24 horas para la zona horaria de la aplicación.
function localTime(date: Date): string {
  return TIME_FORMAT.format(date)
}

type AvailabilityOverlap = {
  start: Date
  end: Date
  userIds: string[]
}

// Divide el día en segmentos según cada inicio/fin y devuelve los intervalos
// donde coinciden dos o más miembros. Fusiona segmentos contiguos con el mismo grupo.
function findAvailabilityOverlaps(
  slots: AvailabilitySlot[]
): AvailabilityOverlap[] {

  const validSlots = slots
    .map(slot => ({
      userId: slot.user_id,
      start: new Date(slot.starts_at).getTime(),
      end: new Date(slot.ends_at).getTime(),
    }))
    .filter(slot =>
      Number.isFinite(slot.start) &&
      Number.isFinite(slot.end) &&
      slot.end > slot.start
    )

  const boundaries = [
    ...new Set(
      validSlots.flatMap(slot => [slot.start, slot.end])
    )
  ].sort((a, b) => a - b)

  const overlaps: AvailabilityOverlap[] = []

  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i]
    const end = boundaries[i + 1]

    const userIds = [
      ...new Set(
        validSlots
          .filter(slot => slot.start <= start && slot.end >= end)
          .map(slot => slot.userId)
      )
    ].sort()

    // Una coincidencia requiere al menos dos personas.
    if (userIds.length < 2) continue

    const previous = overlaps[overlaps.length - 1]

    const sameMembers =
      previous &&
      previous.userIds.length === userIds.length &&
      previous.userIds.every((id, index) => id === userIds[index])

    // Une los intervalos consecutivos cuando coinciden las mismas personas.
    if (previous && previous.end.getTime() === start && sameMembers) {
      previous.end = new Date(end)
    } else {
      overlaps.push({
        start: new Date(start),
        end: new Date(end),
        userIds,
      })
    }
  }

  return overlaps
}


function buildMiniMonthDays(month: Temporal.PlainDate): Temporal.PlainDate[] {
  const first = month.with({ day: 1 })
  const gridStart = first.subtract({ days: first.dayOfWeek - 1 })
  return Array.from({ length: 42 }, (_, days) => gridStart.add({ days }))
}

// Mini calendario lateral: permite cambiar de mes y seleccionar una fecha.
function MiniCalendar({
  monthDate,
  selectedDate,
  onSelectDate,
  onChangeMonth,
}: {
  monthDate: Temporal.PlainDate
  selectedDate: string
  onSelectDate: (date: Temporal.PlainDate) => void
  onChangeMonth: (direction: -1 | 1) => void
}) {
  const days = buildMiniMonthDays(monthDate)
  const weekdayLabels = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

  return (
    <section className="mini-calendar">
      <div className="mini-calendar__heading">
        <strong>{MONTH_FORMAT.format(calendarDate(monthDate))}</strong>
        <div>
          <button type="button" aria-label="Mes anterior" onClick={() => onChangeMonth(-1)}>
            <ChevronLeft size={15} />
          </button>
          <button type="button" aria-label="Mes siguiente" onClick={() => onChangeMonth(1)}>
            <ChevronRight size={15} />
          </button>
        </div>
      </div>

      <div className="mini-calendar__grid mini-calendar__weekdays">
        {weekdayLabels.map((day) => <span key={day}>{day}</span>)}
      </div>

      <div className="mini-calendar__grid">
        {days.map((day) => {
          const key = day.toString()
          const isCurrentMonth = day.month === monthDate.month
          const isSelected = key === selectedDate
          return (
            <button
              key={key}
              type="button"
              className={`mini-calendar__day${isCurrentMonth ? '' : ' is-outside'}${isSelected ? ' is-selected' : ''}`}
              onClick={() => onSelectDate(day)}
              aria-pressed={isSelected}
            >
              <span>{day.day}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

// Personaliza el contenido de cada evento FullCalendar: disponibilidad o evento programado.
function CalendarEventContent(arg: {
  event: {
    title: string
    extendedProps: Record<string, unknown>
  }
  timeText: string
  availableMembers?: readonly CalendarMember[]
  votingMembers: readonly CalendarMember[]
}) {
  const props = arg.event.extendedProps
  const kind = String(props.kind ?? 'scheduled')
  const watched = props.watched === true
  const voting = kind === 'voting'

  if (kind === 'availability') {
    return (
      <div className="calendar-availability" role="group" aria-label="Miembros disponibles">
        {arg.availableMembers?.map((member) => (
          <span key={member.id} role="img" aria-label={member.display_name}>
            <MemberAvatar member={member} size="small" />
          </span>
        ))}
      </div>
    )
  }

  const responses = voting
    ? new Map((props.votes as OpenVotingDate['votes']).map((vote) => [vote.user_id, vote.response]))
    : null

  return (
    <div className={'calendar-event calendar-event--scheduled' + (watched ? ' is-watched' : '') + (voting ? ' is-voting' : '')}
      title={arg.event.title + (voting ? ' · En votación' : watched ? ' · Realizada' : '')}>
      <div className="calendar-event__heading">
        {arg.timeText && <span className="calendar-event__time">{arg.timeText}</span>}
        {props.monthlyMemberPick === true
          ? <span className="monthly-member-star" role="img" aria-label="Elección del miembro del mes" title="Elección del miembro del mes"><Star size={12} /></span>
          : <CalendarDays size={12} />}
        <span className="calendar-event__title">{arg.event.title}</span>
        {watched && <span className="calendar-event__watched">Realizada</span>}
        {voting && <span className="calendar-event__vote-label">Votar</span>}
      </div>
      {responses && arg.votingMembers.length > 0 && (
        <div className="calendar-event__voters" role="group" aria-label="Respuestas a esta fecha">
          {arg.votingMembers.map((member) => {
            const response = responses.get(member.id)
            const label = member.display_name + ': ' + (response ? DATE_VOTE_LABEL[response] : 'Sin voto')
            return (
              <span className="calendar-event__voter" key={member.id} data-response={response ?? 'none'}
                role="img" aria-label={label} title={label}>
                <MemberAvatar member={member} size="small" />
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Componente de página: coordina estado de UI, consultas y acciones del usuario.
export default function CalendarPage() {
  const { user, profile, loading: authLoading } = useAuth()
  const { search } = useLocation()
  const voteLink = new URLSearchParams(search)
  const linkedOption = useRef(voteLink.get('votar'))
  const gachaLink = voteLink.get('gacha')
  const linkedDate = voteLink.has('votar') || gachaLink ? voteLink.get('fecha') : null
  const [gachaTarget, setGachaTarget] = useState<string | null | undefined>(() =>
    gachaLink && /^[a-f0-9-]{36}$/i.test(gachaLink) ? gachaLink : undefined,
  )
  const [viewMode, setViewMode] = useState<ViewMode>('month')
  const [activityGenre, setActivityGenre] = useState('')
  const [activityCategory, setActivityCategory] = useState<EventCategory | 'all'>('all')
  const [suggestionBoxOpen, setSuggestionBoxOpen] = useState(false)
  const [today, setToday] = useState(() => dateKey(new Date()))
  const [referenceDate, setReferenceDate] = useState(() => {
    if (linkedDate && /^\d{4}-\d{2}-\d{2}$/.test(linkedDate)) {
      try { return Temporal.PlainDate.from(linkedDate) } catch { /* Usa la fecha actual. */ }
    }
    return santiagoDay(new Date())
  })
  const [miniMonth, setMiniMonth] = useState(referenceDate)
  const [selectedDate, setSelectedDate] = useState(referenceDate.toString())
  const selectedDayIsPast = selectedDate < today
  const [showAvailability, setShowAvailability] = useState(false)
  const [showMiniCalendar, setShowMiniCalendar] = useState(false)
  const [data, setData] = useState<CalendarData>({
    members: [],
    availability: [],
    scheduledEvents: [],
    backlogEvents: [],
    completedActivities: [],
    votingDates: [],
  })
  const [visibleRange, setVisibleRange] = useState<VisibleRange>(() => ({
    start: santiagoDayStart(referenceDate.with({ day: 1 }).subtract({ months: 1 })),
    end: santiagoDayStart(referenceDate.with({ day: 1 }).add({ months: 2 })),
  }))
  const [loadingData, setLoadingData] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [pageError, setPageError] = useState('')
  const [panelError, setPanelError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [hiddenMemberIds, setHiddenMemberIds] = useState<string[]>([])
  const [startTime, setStartTime] = useState('18:00')
  const [endTime, setEndTime] = useState('23:00')
  const [note, setNote] = useState('')
  const [savingAvailability, setSavingAvailability] = useState(false)
  const [proposalModalOpen, setProposalModalOpen] = useState(false)
  const [editingProposal, setEditingProposal] = useState<BacklogEvent | null>(null)
  const [monthlyFeatureVersion, setMonthlyFeatureVersion] = useState(0)
  const [proposalOrder, setProposalOrder] = useState<{ key: string; ids: string[] }>()
  const [proposalSuccessMessage, setProposalSuccessMessage] = useState('')
  const [proposalError, setProposalError] = useState('')
  const [removingProposalId, setRemovingProposalId] = useState<string | null>(null)
  const [proposalTarget, setProposalTarget] = useState<{
    mode: 'schedule' | 'vote'
    eventId: string
    initialDate: string | null
    initialStartTime: string | null
    focusOptionId?: string
  } | null>(null)
  const [scheduledModalEventId, setScheduledModalEventId] = useState<string | null>(null)
  const [ratingEventId, setRatingEventId] = useState<string | null>(null)
  const pendingTrayRef = useRef<HTMLElement | null>(null)
  const loadRequest = useRef(0)
  const ready = !authLoading && profile?.membership_status === 'approved' && !profile.must_change_password

  useEffect(() => {
    let timer: number
    function updateDay() {
      window.clearTimeout(timer)
      const now = new Date()
      const day = santiagoDay(now)
      setToday(day.toString())
      const next = Date.parse(santiagoDayStart(day.add({ days: 1 })))
      timer = window.setTimeout(updateDay, Math.max(100, next - now.getTime()))
    }
    updateDay()
    window.addEventListener('focus', updateDay)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', updateDay)
    }
  }, [])

  // Recarga la información para el rango que está mostrando FullCalendar.
  const refreshData = useCallback(async () => {
    const request = ++loadRequest.current
    setRefreshing(true)
    setPageError('')

    try {
      const result = await loadCalendarData(visibleRange.start, visibleRange.end)
      if (request !== loadRequest.current) return
      setData(result)
      if (linkedOption.current) {
        const option = result.votingDates.find((date) => date.id === linkedOption.current)
        if (option) {
          const start = new Date(option.starts_at)
          linkedOption.current = null
          setProposalTarget({
            mode: 'vote', eventId: option.event_id, focusOptionId: option.id,
            initialDate: dateKey(start), initialStartTime: localTime(start),
          })
        }
      }
    } catch (error) {
      if (request === loadRequest.current) {
        setPageError(error instanceof Error ? error.message : 'No se pudo cargar el calendario.')
      }
    } finally {
      if (request === loadRequest.current) {
        setLoadingData(false)
        setRefreshing(false)
      }
    }
  }, [visibleRange])

  useEffect(() => {
    if (!ready) return
    void refreshData()
    const onFocus = () => void refreshData()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [ready, refreshData])

  // Habilita drag and drop desde las tarjetas de la bandeja inferior hacia FullCalendar.
  useEffect(() => {
    const trayEl = pendingTrayRef.current
    if (!trayEl) return

    const draggable = new Draggable(trayEl, {
      itemSelector: '.agenda-pending-card__calendar-drag[data-event-id]',
      minDistance: 8,
      eventData: (el) => ({
        title: el.dataset.eventTitle ?? 'Actividad',
        create: false,
      }),
    })

    return () => {
      draggable.destroy()
    }
  }, [loadingData])

  // Índice por ID para resolver rápidamente nombre, avatar y color de cada bloque.
  const membersById = useMemo(
    () => new Map(data.members.map((member) => [member.id, member])),
    [data.members],
  )

  const visibleAvailability = useMemo(
    () => data.availability.filter((slot) => !hiddenMemberIds.includes(slot.user_id)),
    [data.availability, hiddenMemberIds],
  )

  const availabilityByDay = useMemo(() => {
    const dailyMembers = new Map<string, Map<string, CalendarMember>>()
    const startOfToday = Date.parse(santiagoDayStart(Temporal.PlainDate.from(today)))
    const from = Math.max(startOfToday, Date.parse(visibleRange.start))
    const to = Date.parse(visibleRange.end)
    for (const slot of visibleAvailability) {
      const member = membersById.get(slot.user_id)
      const startsAt = Math.max(from, Date.parse(slot.starts_at))
      const endsAt = Math.min(to, Date.parse(slot.ends_at))
      if (!member || !(startsAt < endsAt)) continue
      let day = santiagoDay(new Date(startsAt))
      while (Date.parse(santiagoDayStart(day)) < endsAt) {
        const key = day.toString()
        const members = dailyMembers.get(key) ?? new Map<string, CalendarMember>()
        members.set(member.id, member)
        dailyMembers.set(key, members)
        day = day.add({ days: 1 })
      }
    }
    return new Map([...dailyMembers].map(([day, members]) => [day, [...members.values()]]))
  }, [visibleAvailability, membersById, today, visibleRange])

  const calendarEvents = useMemo<CalendarEventItem[]>(() => {
    const availabilityEvents: CalendarEventItem[] = [...availabilityByDay.keys()].map((day) => ({
      id: 'availability-' + day,
      title: 'Disponibilidad',
      start: day,
      allDay: true,
      interactive: false,
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      textColor: 'var(--agenda-text)',
      display: 'block',
      extendedProps: { kind: 'availability' },
    }))

    const titleWithEpisode = (event: BacklogEvent | ScheduledEvent) =>
      [event.title, episodeLabel(event)].filter(Boolean).join(' · ')
    const completedIds = new Set(data.completedActivities.map((event) => event.id))
    const pendingById = new Map(data.backlogEvents.map((event) => [event.id, event]))
    const votingEvents: CalendarEventItem[] = data.votingDates.flatMap((date) => {
      const proposal = pendingById.get(date.event_id)
      if (!proposal) return []
      return [{
        id: 'vote-' + date.id, title: titleWithEpisode(proposal), start: date.starts_at, end: calendarDisplayEnd(date.starts_at, date.ends_at),
        backgroundColor: 'var(--agenda-warning-bg)', borderColor: 'var(--agenda-warning)',
        textColor: 'var(--agenda-warning)', display: 'block', interactive: true,
        extendedProps: { kind: 'voting', eventId: proposal.id, optionId: date.id, startsAt: date.starts_at, votes: date.votes },
      }]
    })
    const eventItems: CalendarEventItem[] = data.scheduledEvents.map((event: ScheduledEvent) => ({
      id: `event-${event.id}`,
      title: titleWithEpisode(event),
      start: event.starts_at,
      end: calendarDisplayEnd(event.starts_at, event.ends_at),
      backgroundColor: completedIds.has(event.id) ? 'var(--agenda-hover)' : 'var(--agenda-selection)',
      borderColor: completedIds.has(event.id) ? 'var(--agenda-muted)' : 'var(--agenda-blue)',
      textColor: 'var(--agenda-text)',
      display: 'block',
      extendedProps: {
        kind: 'scheduled',
        watched: completedIds.has(event.id),
        monthlyMemberPick: event.monthly_member_pick,
        eventId: event.id,
        category: event.category,
        location: event.location,
        coverPath: event.cover_path,
      },
    }))

    return [...eventItems, ...votingEvents, ...availabilityEvents]
  }, [data.scheduledEvents, data.completedActivities, data.backlogEvents, data.votingDates, availabilityByDay])

  // Disponibilidad de todos los miembros para la fecha elegida.
  const selectedDaySlots = useMemo(() => {
    if (selectedDayIsPast) return []
    const day = Temporal.PlainDate.from(selectedDate)
    const start = Date.parse(santiagoDayStart(day))
    const end = Date.parse(santiagoDayStart(day.add({ days: 1 })))
    return data.availability.flatMap((slot) => {
      const startsAt = Math.max(start, Date.parse(slot.starts_at))
      const endsAt = Math.min(end, Date.parse(slot.ends_at))
      return startsAt < endsAt
        ? [{ ...slot, starts_at: new Date(startsAt).toISOString(), ends_at: new Date(endsAt).toISOString() }]
        : []
    }).sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  }, [data.availability, selectedDate, selectedDayIsPast])

  // Las coincidencias respetan los filtros de miembros.
  const selectedDayVisibleSlots = useMemo(
    () => selectedDaySlots.filter(
      slot => !hiddenMemberIds.includes(slot.user_id)
    ),
    [selectedDaySlots, hiddenMemberIds]
  )

  // Intersecciones horarias del día, calculadas a partir de bloques visibles.
  const availabilityOverlaps = useMemo(
    () => findAvailabilityOverlaps(selectedDayVisibleSlots),
    [selectedDayVisibleSlots]
  )

  const groupDaySlots = selectedDayVisibleSlots.filter((slot) => slot.user_id !== user?.id)

  const mySelectedDaySlots = useMemo(() => {
    if (!user) return []
    return selectedDaySlots.filter((slot) => slot.user_id === user.id)
  }, [selectedDaySlots, user])

  const mySelectedDate = useMemo(() => {
    return calendarDate(Temporal.PlainDate.from(selectedDate))
  }, [selectedDate])

  function moveReferenceDate(direction: -1 | 1) {
    const next = viewMode === 'month'
      ? referenceDate.add({ months: direction })
      : referenceDate.add({ days: direction * (viewMode === 'week' ? 7 : 1) })
    selectMiniDate(next)
  }

  function selectMiniDate(date: Temporal.PlainDate) {
    setSelectedDate(date.toString())
    setReferenceDate(date)
    setMiniMonth(date)
  }

  function handleDateClick(info: { date: Date; allDay: boolean }) {
    setSelectedDate(dateKey(info.date))
    setPanelError('')
    setSuccessMessage('')
    if (!info.allDay) {
      const start = new Date(info.date)
      const end = new Date(start.getTime() + 60 * 60 * 1000)
      setStartTime(localTime(start))
      setEndTime(localTime(end))
    }
  }

  function handleTimeSelection(info: { start: Date; end: Date; allDay: boolean }) {
    setSelectedDate(dateKey(info.start))
    setPanelError('')
    setSuccessMessage('')
    if (info.allDay) return

    if (dateKey(info.start) !== dateKey(info.end)) {
      setPanelError('La disponibilidad debe quedar dentro de un mismo día. Puedes crear otro bloque para el día siguiente.')
      return
    }

    setStartTime(localTime(info.start))
    setEndTime(localTime(info.end))
  }

  // Valida rango, evita solapamientos propios y persiste el intervalo en Supabase.
  async function handleSaveAvailability(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPanelError('')
    setSuccessMessage('')

    if (!user) {
      setPanelError('No se encontró una sesión activa.')
      return
    }

    if (selectedDate < dateKey(new Date())) {
      setPanelError('Elige hoy o una fecha posterior para registrar disponibilidad.')
      return
    }

    if (!selectedDate || !startTime || !endTime) {
      setPanelError('Selecciona una fecha y un horario completo.')
      return
    }

    let startsAt: Date
    let endsAt: Date
    try {
      startsAt = new Date(santiagoDateTimeToIso(selectedDate, startTime))
      endsAt = new Date(santiagoDateTimeToIso(selectedDate, endTime))
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'No se pudo interpretar el horario.')
      return
    }

    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
      setPanelError('La hora de término debe ser posterior a la hora de inicio.')
      return
    }

    const hasOverlap = mySelectedDaySlots.some((slot) => {
      const existingStart = new Date(slot.starts_at)
      const existingEnd = new Date(slot.ends_at)
      return startsAt < existingEnd && endsAt > existingStart
    })

    if (hasOverlap) {
      setPanelError('Ese horario se superpone con otro bloque que ya registraste.')
      return
    }

    setSavingAvailability(true)
    try {
      await createAvailabilitySlot({
        userId: user.id,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        note: note.trim() || null,
      })
      setNote('')
      setSuccessMessage('Tu disponibilidad quedó guardada.')
      await refreshData()
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'No se pudo guardar el horario.')
    } finally {
      setSavingAvailability(false)
    }
  }

  // Elimina uno de los bloques propios del día seleccionado.
  async function handleDeleteAvailability(slot: AvailabilitySlot) {
    if (!user) return
    const accepted = window.confirm('¿Eliminar este bloque de disponibilidad?')
    if (!accepted) return

    setPanelError('')
    setSuccessMessage('')
    try {
      await deleteAvailabilitySlot(slot.id, user.id)
      setSuccessMessage('Bloque eliminado.')
      await refreshData()
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'No se pudo eliminar el horario.')
    }
  }

  // Alterna la visibilidad de un miembro sin borrar su disponibilidad de la base de datos.
  function toggleMember(memberId: string) {
    setHiddenMemberIds((current) => current.includes(memberId)
      ? current.filter((id) => id !== memberId)
      : [...current, memberId])
  }

  const activeProposal = proposalTarget
    ? data.backlogEvents.find((item) => item.id === proposalTarget.eventId)
    : undefined

  const activeRatingEvent = data.completedActivities.find((activity) => activity.id === ratingEventId)

  const activeScheduledEvent = useMemo(
    () =>
      scheduledModalEventId
        ? (data.scheduledEvents.find((item) => item.id === scheduledModalEventId)
          ?? data.completedActivities.find((item) => item.id === scheduledModalEventId) ?? null)
        : null,
    [scheduledModalEventId, data.scheduledEvents, data.completedActivities],
  )

  if (authLoading) {
    return <main className="calendar-loading">Comprobando sesión...</main>
  }

  if (!user || !profile) return <Navigate to={{ pathname: "/login", search: voteLink.has("votar") || gachaLink ? search : "" }} replace />
  if (profile.membership_status !== 'approved' || profile.must_change_password) {
    return <Navigate to="/" replace />
  }

  const monthTitle = MONTH_FORMAT.format(calendarDate(referenceDate))

  function openSchedule(backlogEvent: BacklogEvent, droppedDate?: Date, allDay = true) {
    const targetDate = droppedDate ? dateKey(droppedDate) : null
    const targetTime = droppedDate && !allDay ? localTime(droppedDate) : null
    if (targetDate) setSelectedDate(targetDate)

    setProposalError('')
    setProposalTarget({
      mode: 'schedule', eventId: backlogEvent.id, initialDate: targetDate, initialStartTime: targetTime,
    })
  }

  function handleExternalDrop(info: {
    date: Date
    allDay: boolean
    draggedEl: HTMLElement
  }) {
    const eventId = info.draggedEl.dataset.eventId
    if (!eventId) return

    const droppedEvent = data.backlogEvents.find((item) => item.id === eventId)
    if (!droppedEvent) return

    openSchedule(droppedEvent, info.date, info.allDay)
  }

  function handleCalendarEventClick(info: {
    event: { extendedProps: Record<string, unknown> }
  }) {
    const kind = String(info.event.extendedProps.kind ?? '')
    const { eventId, optionId, startsAt } = info.event.extendedProps
    if (typeof eventId !== 'string' || !eventId) return
    if (kind === 'voting' && typeof startsAt === 'string' && typeof optionId === 'string') {
      const start = new Date(startsAt)
      setProposalTarget({
        mode: 'vote', eventId, focusOptionId: optionId, initialDate: dateKey(start), initialStartTime: localTime(start),
      })
    }
    if (kind === 'scheduled') setScheduledModalEventId(eventId)
  }

  function handleProposalCreated(created: CreatedProposalResult) {
    setProposalSuccessMessage('Sugerencia «' + created.title + (editingProposal ? '» actualizada.' : '» publicada en la bandeja.'))
    if (editingProposal) setMonthlyFeatureVersion((version) => version + 1)
    void refreshData()
  }

  async function handleRemoveProposal(event: BacklogEvent) {
    if (removingProposalId || !window.confirm('¿Eliminar «' + event.title + '» de la bandeja para todos?')) return
    setRemovingProposalId(event.id)
    setProposalError('')
    setProposalSuccessMessage('')
    try {
      await removeProposal(event.id)
      setMonthlyFeatureVersion((version) => version + 1)
      setProposalSuccessMessage('Sugerencia eliminada de la bandeja.')
      await refreshData()
    } catch (error) {
      await refreshData()
      setProposalError(error instanceof Error ? error.message : 'No se pudo eliminar la sugerencia.')
    } finally {
      setRemovingProposalId(null)
    }
  }

  const matchesCategory = (event: BacklogEvent | ScheduledEvent) =>
    activityCategory === 'all' || event.category === activityCategory
  const genresFor = (event: BacklogEvent | ScheduledEvent) => event.genres ?? event.catalog_metadata?.genres ?? []
  const pendingByCategory = data.backlogEvents.filter(matchesCategory)
  const historyByCategory = data.completedActivities.filter(matchesCategory)
  const genreChoices = activityCategory === 'all' ? [] : genreOptions(
    [...pendingByCategory, ...historyByCategory].flatMap(genresFor),
  )
  const selectedGenre = genreChoices.some((genre) => genreKey(genre) === activityGenre) ? activityGenre : ''
  const orderKey = 'emperium-pending-order:' + user.id
  let savedOrder = proposalOrder?.key === orderKey ? proposalOrder.ids : []
  if (proposalOrder?.key !== orderKey) {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(orderKey) ?? '[]')
      if (Array.isArray(stored)) savedOrder = stored.filter((id): id is string => typeof id === 'string')
    } catch { /* El navegador puede bloquear el almacenamiento local. */ }
  }
  const orderById = new Map(savedOrder.map((id, index) => [id, index]))
  const orderedBacklog = [...data.backlogEvents].sort((a, b) => (orderById.get(a.id) ?? -1) - (orderById.get(b.id) ?? -1))
  const pendingActivities = orderedBacklog.filter((event) => matchesCategory(event) && matchesGenre(genresFor(event), selectedGenre))
  function reorderPending(from: number, to: number) {
    if (from === to || !pendingActivities[from] || !pendingActivities[to]) return
    const visible = pendingActivities.map(({ id }) => id)
    const visibleSet = new Set(visible)
    const [moved] = visible.splice(from, 1)
    visible.splice(to, 0, moved)
    let index = 0
    const ids = orderedBacklog.map(({ id }) => visibleSet.has(id) ? visible[index++] : id)
    setProposalOrder({ key: orderKey, ids })
    try { localStorage.setItem(orderKey, JSON.stringify(ids)) } catch { /* Conserva el orden en la vista actual. */ }
  }
  const activityHistory = historyByCategory.filter((event) => matchesGenre(genresFor(event), selectedGenre))

  return (
    <main className="agenda-app">
      <header className="agenda-topbar">
        <Link to="/" className="agenda-brand" aria-label="Volver al inicio">
          <Brand />
        </Link>

        <div className="agenda-topbar__navigation">
          <button type="button" className="agenda-today-button" onClick={() => {
            selectMiniDate(santiagoDay(new Date()))
          }}>Hoy</button>
          <button type="button" className="agenda-icon-button" aria-label="Anterior" onClick={() => moveReferenceDate(-1)}>
            <ChevronLeft size={18} />
          </button>
          <button type="button" className="agenda-icon-button" aria-label="Siguiente" onClick={() => moveReferenceDate(1)}>
            <ChevronRight size={18} />
          </button>
          <h1>{monthTitle}</h1>
        </div>

        <div className="calendar-topbar-spotlights">
          <CalendarCountdown isAdmin={profile.role === 'admin'} />
          <MonthlyMember key={today.slice(0, 7)} today={today} userId={user.id} isAdmin={profile.role === 'admin'}
            refreshKey={monthlyFeatureVersion}
            members={data.members} movies={data.backlogEvents.filter((event) => event.category === 'movie')}
            onScheduled={(eventId, startsAt) => {
              selectMiniDate(santiagoDay(new Date(startsAt)))
              setScheduledModalEventId(eventId)
              void refreshData()
            }} />
        </div>

        <div className="agenda-topbar__actions">
          <Link to="/recomendaciones" className="agenda-secondary-button agenda-recommendations-trigger"
            aria-label="Recomendaciones" title="Recomendaciones"><ThumbsUp size={17} /><span>Recomendaciones</span></Link>
          <button type="button" className="agenda-secondary-button agenda-suggestion-trigger"
            aria-label="Buzón de sugerencias" aria-haspopup="dialog" title="Buzón de sugerencias"
            onClick={() => setSuggestionBoxOpen(true)}><Mailbox size={17} /><span>Buzón</span></button>
          <div className="agenda-view-switch" role="group" aria-label="Vista del calendario">
            {(['month', 'week', 'day'] as ViewMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                className={viewMode === mode ? 'is-active' : ''}
                onClick={() => setViewMode(mode)}
              >
                {mode === 'month' ? 'Mes' : mode === 'week' ? 'Semana' : 'Día'}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="agenda-icon-button agenda-refresh"
            onClick={() => void refreshData()}
            disabled={refreshing}
            title="Actualizar calendario"
          >
            <RefreshCw size={17} className={refreshing ? 'is-spinning' : ''} />
          </button>
          <Link to="/" className="agenda-back-link"><ArrowLeft size={15} /> Inicio</Link>
        </div>
      </header>

      <nav className="agenda-mobile-nav" aria-label="Secciones del calendario">
        <button type="button" aria-expanded={showMiniCalendar} aria-controls="calendar-mini-panel"
          onClick={() => { setShowMiniCalendar(!showMiniCalendar); setShowAvailability(false) }}><CalendarDays size={16} /> Calendario</button>
        <a href="#calendar-activities"><Layers3 size={16} /> Actividades</a>
        <button type="button" aria-expanded={showAvailability} aria-controls="calendar-availability"
          onClick={() => { setShowAvailability(!showAvailability); setShowMiniCalendar(false) }}><Clock3 size={16} /> Disponibilidad</button>
        <Link to="/" aria-label="Mi perfil"><UserRound size={16} /></Link>
      </nav>

      <div className="agenda-body">
        <aside className={"agenda-sidebar" + (showMiniCalendar ? " is-open" : "")} id="calendar-mini-panel" aria-label="Mini calendario y miembros">
          <MiniCalendar
            monthDate={miniMonth}
            selectedDate={selectedDate}
            onSelectDate={(date) => { selectMiniDate(date); setShowMiniCalendar(false) }}
            onChangeMonth={(direction) => setMiniMonth((current) => current.add({ months: direction }))}
          />
          <section className="agenda-sidebar-members" aria-labelledby="calendar-members-title">
            <div className="agenda-section-heading">
              <Users size={15} />
              <strong id="calendar-members-title">Miembros</strong>
            </div>
            <p className="agenda-empty-small">Filtrar disponibilidad</p>
            {data.members.map((member) => {
              const isVisible = !hiddenMemberIds.includes(member.id)
              return (
                <button
                  type="button"
                  key={member.id}
                  className={`agenda-member-filter${isVisible ? '' : ' is-hidden'}`}
                  onClick={() => toggleMember(member.id)}
                  aria-pressed={isVisible}
                >
                  <MemberIdentity member={member} bar />
                </button>
              )
            })}
            {data.members.length === 0 && <p className="agenda-empty-small">No hay miembros activos.</p>}
          </section>
        </aside>

        <section className="agenda-calendar-area" id="calendar-main">
          <div className="agenda-calendar-heading">
            <div>
              <h2>{viewMode === 'month' ? 'Vista mensual' : viewMode === 'week' ? 'Vista semanal' : 'Vista diaria'}</h2>
            </div>
            <span className="agenda-selected-date">{LONG_DATE_FORMAT.format(mySelectedDate)}</span>
          </div>

          {pageError && <div className="agenda-alert agenda-alert--error">{pageError}</div>}
          {loadingData ? (
            <div className="agenda-calendar-loading">Cargando disponibilidad y eventos...</div>
          ) : (
            <div className="agenda-calendar-frame">
              {/* FullCalendar 7: vistas, zona horaria, selección de fechas y renderizado personalizado. */}
              <FullCalendar
                key={viewMode + "-" + referenceDate.toString()}
                plugins={[classicTheme, dayGridPlugin, timeGridPlugin, interactionPlugin]}
                locale={spanishLocale}
                initialView={viewMode === 'month' ? 'dayGridMonth' : viewMode === 'week' ? 'timeGridWeek' : 'timeGridDay'}
                initialDate={referenceDate.toString()}
                headerToolbar={false}
                height="100%"
                expandRows
                firstDay={1}
                fixedWeekCount={false}

                dayCellClass={(info) => [
                  'agenda-day', dateKey(info.date) === selectedDate && 'is-selected',
                  info.isToday && 'is-today', info.isOther && 'is-outside',
                ].filter(Boolean).join(' ')}
                dayCellTopClass="agenda-day-top"
                dayCellTopInnerClass="agenda-day-number"
                dayLaneClass={(info) => [
                  'agenda-day-lane', dateKey(info.date) === selectedDate && 'is-selected', info.isToday && 'is-today',
                ].filter(Boolean).join(' ')}
                dayHeaderClass={(info) => [
                  'agenda-day-header',
                  dateKey(info.date) === selectedDate && viewMode !== 'month' && 'is-selected',
                  info.isToday && viewMode !== 'month' && 'is-today',
                ].filter(Boolean).join(' ')}
                rowEventClass="agenda-calendar-entry"

                dayMaxEvents={3}
                nowIndicator
                selectable
                selectMirror
                selectOverlap={false}
                droppable
                timeZone={CALENDAR_TIME_ZONE}
                slotMinTime="07:00:00"
                slotMaxTime="24:00:00"
                slotDuration="00:30:00"
                slotHeaderFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
                eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
                events={calendarEvents}
                dateClick={handleDateClick}
                select={handleTimeSelection}
                drop={handleExternalDrop}
                eventClick={handleCalendarEventClick}
                datesSet={(info) => {
                  const next = { start: info.start.toISOString(), end: info.end.toISOString() }
                  setVisibleRange((current) => current.start === next.start && current.end === next.end ? current : next)
                }}
                eventContent={(arg) => <CalendarEventContent event={arg.event} timeText={arg.timeText}
                  availableMembers={availabilityByDay.get(arg.event.startStr)} votingMembers={data.members} />}
                noEventsContent="No hay actividades en estas fechas."
              />
            </div>
          )}
        </section>

        {/* Panel lateral derecho: alta/baja de disponibilidad y coincidencias del día. */}
        <aside className={"agenda-availability-panel" + (showAvailability ? " is-open" : "")} id="calendar-availability">
          <div className="agenda-panel-heading">
            <span className="agenda-panel-icon"><Clock3 size={18} /></span>
            <div>
              <h2>Disponibilidad</h2>
              <p>Define cuándo puedes</p>
            </div>
          </div>

          <div className="agenda-selected-day-box">
            <span>DÍA SELECCIONADO</span>
            <strong>{LONG_DATE_FORMAT.format(mySelectedDate)}</strong>
          </div>

          <form className="agenda-availability-form" onSubmit={handleSaveAvailability}>
            <label htmlFor="availability-date">Fecha</label>
            <input
              id="availability-date"
              type="date"
              min={today}
              value={selectedDate}
              onChange={(event) => {
                if (!event.target.value) return
                setSelectedDate(event.target.value)
                setPanelError('')
                setSuccessMessage('')
              }}
              required
            />

            <div className="agenda-time-fields">
              <div>
                <label htmlFor="availability-start">Desde</label>
                <input
                  id="availability-start"
                  type="time"
                  value={startTime}
                  onChange={(event) => setStartTime(event.target.value)}
                  required
                />
              </div>
              <div>
                <label htmlFor="availability-end">Hasta</label>
                <input
                  id="availability-end"
                  type="time"
                  value={endTime}
                  onChange={(event) => setEndTime(event.target.value)}
                  required
                />
              </div>
            </div>

            <label htmlFor="availability-note">Nota (opcional)</label>
            <input
              id="availability-note"
              type="text"
              maxLength={500}
              placeholder="Ej. Después de la pega"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />

            {panelError && <p className="agenda-inline-message agenda-inline-message--error">{panelError}</p>}
            {successMessage && <p className="agenda-inline-message agenda-inline-message--success">{successMessage}</p>}

            <button type="submit" className="agenda-primary-button" disabled={savingAvailability || selectedDayIsPast}>
              {savingAvailability ? 'Guardando...' : 'Guardar disponibilidad'}
            </button>
          </form>

          {selectedDayIsPast ? (
            <p className="agenda-empty-small">La disponibilidad de este día ya pasó.</p>
          ) : (
            <>
              <div className="agenda-my-slots">
                <div className="agenda-section-heading">
                  <CalendarDays size={15} />
                  <strong>Mis horarios</strong>
                </div>
                {mySelectedDaySlots.length === 0 ? (
                  <p className="agenda-empty-small">Todavía no has registrado disponibilidad para este día.</p>
                ) : (
                  mySelectedDaySlots.map((slot) => (
                    <div className="agenda-slot-row" key={slot.id}>
                      <div>
                        <strong>{localTime(new Date(slot.starts_at))} – {localTime(new Date(slot.ends_at))}</strong>
                        {slot.note && <span>{slot.note}</span>}
                      </div>
                      <button type="button" onClick={() => void handleDeleteAvailability(slot)} title="Eliminar horario" aria-label="Eliminar horario">
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))
                )}
              </div>


              <details className="agenda-my-slots agenda-availability-toggle" open>
                <summary className="agenda-section-heading">
                  <Users size={15} />
                  <strong>Horarios del grupo</strong>
                  <ChevronDown className="agenda-availability-toggle__chevron" size={15} />
                </summary>
                {groupDaySlots.length === 0 ? (
                  <p className="agenda-empty-small">Aún no hay horarios del grupo para este día.</p>
                ) : (
                  <ul className="member-responses">
                    {groupDaySlots.map((slot) => {
                      const member = membersById.get(slot.user_id)
                      return member && (
                        <li key={slot.id}>
                          <MemberIdentity member={member} bar
                            status={localTime(new Date(slot.starts_at)) + ' – ' + localTime(new Date(slot.ends_at))} />
                        </li>
                      )
                    })}
                  </ul>
                )}
              </details>
              <details className="agenda-overlaps agenda-availability-toggle" open>
                <summary className="agenda-section-heading">
                  <Users size={15} />
                  <strong>Coincidencias del día</strong>
                  <span className="agenda-overlaps__count">
                    {availabilityOverlaps.length}
                  </span>
                  <ChevronDown className="agenda-availability-toggle__chevron" size={15} />
                </summary>

                {availabilityOverlaps.length === 0 ? (
                  <p className="agenda-empty-small">
                    Cuando al menos dos miembros coincidan en un horario,
                    aparecerán aquí.
                  </p>
                ) : (
                  <div className="agenda-overlaps__list">
                    {availabilityOverlaps.map((overlap) => {
                      const matchedMembers = overlap.userIds
                        .map(id => membersById.get(id))
                        .filter(
                          (member): member is CalendarMember => member !== undefined
                        )

                      return (
                        <div
                          className="agenda-overlap"
                          key={`${overlap.start.toISOString()}-${overlap.userIds.join('-')}`}
                        >
                          <div className="agenda-overlap__heading">
                            <strong>
                              {localTime(overlap.start)} – {localTime(overlap.end)}
                            </strong>
                            <span>
                              {matchedMembers.length} disponibles
                            </span>
                          </div>

                          <div className="agenda-overlap__members">
                            {matchedMembers.map(member => (
                              <div
                                className="agenda-overlap__member"
                                key={member.id}
                                title={member.display_name}
                              >
                                <MemberIdentity member={member} status="Disponible" bar />
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </details>
            </>
          )}
        </aside>
      </div>

      {/* Bandeja inferior: eventos aprobados que aún no tienen fecha definitiva. */}
      <section className="agenda-pending-tray" ref={pendingTrayRef} id="calendar-activities">
        <div className="agenda-pending-heading">
          <div>
            <h2>Pendientes por programar</h2>
            <p>
              Arrastra la portada a un día del calendario o pulsa «Programar» para elegir una fecha.
            </p>
          </div>
          <div className="agenda-pending-heading__actions">
            <span className="agenda-pending-count">
              {pendingActivities.length}{' '}
              {pendingActivities.length === 1 ? 'actividad' : 'actividades'}
            </span>
            <button type="button" className="agenda-gacha-button" onClick={() => setGachaTarget(null)}>
              <Dice5 size={17} /> Película al azar
            </button>
            <button
              type="button"
              className="agenda-suggest-button"
              onClick={() => {
                setProposalSuccessMessage('')
                setEditingProposal(null)
                setProposalModalOpen(true)
              }}
            >
              <Plus size={16} />
              Añadir sugerencia
            </button>
          </div>
        </div>

        <div className="agenda-category-grid agenda-activity-filters" role="group" aria-label="Filtrar actividades por categoría">
          <button type="button" className={`agenda-category-chip${activityCategory === 'all' ? ' is-selected' : ''}`}
            aria-pressed={activityCategory === 'all'} onClick={() => { setActivityCategory('all'); setActivityGenre('') }}>Todas</button>
          {EVENT_CATEGORY_OPTIONS.map(({ value, label }) => (
            <button key={value} type="button" className={`agenda-category-chip${activityCategory === value ? ' is-selected' : ''}`}
              aria-pressed={activityCategory === value} onClick={() => { setActivityCategory(value); setActivityGenre('') }}>
              <CategoryIcon category={value} size={14} /> {label}
            </button>
          ))}
          {genreChoices.length > 0 && <GenreFilter options={genreChoices} value={selectedGenre} onChange={setActivityGenre} />}
        </div>

        {proposalError && <p className="agenda-inline-message agenda-inline-message--error" role="alert">{proposalError}</p>}
        {proposalSuccessMessage && (
          <div className="agenda-tray-feedback" role="status">
            <span>{proposalSuccessMessage}</span>
            <button
              type="button"
              className="agenda-icon-button"
              onClick={() => setProposalSuccessMessage('')}
              aria-label="Cerrar aviso"
            >
              <X size={15} />
            </button>
          </div>
        )}

        {pendingActivities.length === 0 ? (
          <div className="agenda-pending-empty">
            <CalendarDays size={20} />
            <span>
              {selectedGenre ? 'No hay sugerencias pendientes de este género.'
                : activityCategory === 'all' ? 'Todavía no hay sugerencias pendientes. Usa «Añadir sugerencia» para proponer una actividad al grupo.'
                : 'No hay sugerencias pendientes en esta categoría.'}
            </span>
          </div>
        ) : (
          <PendingProposalList onReorder={reorderPending}>
            {pendingActivities.map((event, index) => (
              <BacklogEventCard
                key={event.id}
                event={event}
                creator={event.created_by ? membersById.get(event.created_by) : undefined}
                currentUserId={user.id}
                onAction={() => openSchedule(event)}
                onRemove={() => void handleRemoveProposal(event)}
                onMove={(offset) => reorderPending(index, index + offset)}
                onEdit={profile.role === 'admin' || event.created_by === user.id ? () => {
                  setEditingProposal(event)
                  setProposalModalOpen(true)
                } : undefined}
                featuredMemberName={event.monthly_feature_member_id ? membersById.get(event.monthly_feature_member_id)?.display_name : undefined}
                removing={removingProposalId === event.id}
              />
            ))}
          </PendingProposalList>
        )}
        <section className="agenda-movie-history" aria-labelledby="activity-history-title">
          <h2 id="activity-history-title">Actividades realizadas</h2>
          {activityHistory.length === 0 ? (
            <p className="agenda-empty-small">{selectedGenre ? 'No hay actividades realizadas de este género.'
              : activityCategory === 'all' ? 'Aún no hay actividades realizadas.'
              : 'No hay actividades realizadas en esta categoría.'}</p>
          ) : (
            <div className="agenda-pending-list">
              {activityHistory.map((activity) => (
                <BacklogEventCard key={activity.id} event={activity} currentUserId={user.id}
                  featuredMemberName={activity.monthly_feature_member_id ? membersById.get(activity.monthly_feature_member_id)?.display_name : undefined}
                  creator={activity.created_by ? membersById.get(activity.created_by) : undefined}
                  membersById={membersById} onRate={() => setRatingEventId(activity.id)}
                  onAction={() => setScheduledModalEventId(activity.id)} />
              ))}
            </div>
          )}
        </section>
      </section>

      {gachaTarget !== undefined && <MovieGachaModal
        linkedRound={gachaTarget} today={today} userId={user.id} isAdmin={profile.role === 'admin'} members={membersById}
        onClose={() => setGachaTarget(undefined)}
        onFinished={() => void refreshData()}
        onShowWinner={(eventId, start) => {
          setGachaTarget(undefined)
          selectMiniDate(santiagoDay(new Date(start)))
          setScheduledModalEventId(eventId)
          void refreshData()
        }}
      />}

      <ProposalModal
        key={editingProposal?.id ?? 'new-proposal'}
        open={proposalModalOpen}
        editing={editingProposal}
        adminMembers={profile.role === 'admin' ? data.members : undefined}
        onClose={() => { setProposalModalOpen(false); setEditingProposal(null) }}
        onCreated={handleProposalCreated}
      />

      {activeProposal && proposalTarget?.mode === 'schedule' && (
        <ScheduleProposalModal
          key={activeProposal.id}
          event={activeProposal}
          initialDate={proposalTarget.initialDate}
          initialTime={proposalTarget.initialStartTime}
          today={today}
          isAdmin={profile.role === 'admin'}
          onClose={() => setProposalTarget(null)}
          onScheduled={(iso, status) => {
            setProposalTarget(null)
            selectMiniDate(santiagoDay(new Date(iso)))
            setProposalSuccessMessage(status === 'completed' ? 'Película registrada como vista.' : 'Actividad programada.')
            void refreshData()
          }}
          onVote={(iso, discordSent) => {
            setProposalTarget(null)
            selectMiniDate(santiagoDay(new Date(iso)))
            setProposalSuccessMessage(discordSent ? 'Fecha abierta a votación y anunciada en Discord.' : 'Fecha abierta a votación.')
            if (!discordSent) setProposalError('La fecha se guardó. Revisa el canal para confirmar el aviso de Discord.')
            void refreshData()
          }}
        />
      )}

      {activeProposal && proposalTarget?.mode === 'vote' && (
        <CoordinationModal
          key={`${activeProposal.id}-${proposalTarget?.initialDate ?? ''}-${proposalTarget?.initialStartTime ?? ''}`}
          event={activeProposal}
          focusOptionId={proposalTarget.focusOptionId}
          initialDate={proposalTarget.initialDate ?? selectedDate}
          initialStartTime={proposalTarget?.initialStartTime ?? null}
          membersById={membersById}
          availability={data.availability}
          currentUserId={user.id}
          isAdmin={profile.role === 'admin'}
          onClose={() => setProposalTarget(null)}
          onForcedDate={(iso) => selectMiniDate(santiagoDay(new Date(iso)))}
          onChanged={async (feedbackMessage) => {
            if (feedbackMessage) {
              setProposalSuccessMessage(feedbackMessage)
            }
            await refreshData()
          }}
        />
      )}

      {suggestionBoxOpen && (
        <SiteSuggestionModal membersById={membersById} isAdmin={profile.role === 'admin'}
          onClose={() => setSuggestionBoxOpen(false)} />
      )}

      {activeRatingEvent && (
        <ActivityRatingModal activity={activeRatingEvent} userId={user.id}
          onClose={() => setRatingEventId(null)} onSaved={() => {
            setRatingEventId(null)
            setProposalSuccessMessage('Valoración guardada.')
            void refreshData()
          }} />
      )}

      {activeScheduledEvent && (
        <ScheduledEventModal
          key={activeScheduledEvent.id}
          event={activeScheduledEvent}
          completed={data.completedActivities.some((activity) => activity.id === activeScheduledEvent.id)}
          membersById={membersById}
          currentUserId={user.id}
          isAdmin={profile.role === 'admin'}
          onPublished={refreshData}
          onClose={() => setScheduledModalEventId(null)}
        />
      )}
    </main>
  )
}
