import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ExternalLink, Pencil, Plus, ThumbsDown, ThumbsUp } from 'lucide-react'
import { isCatalogImage, type SteamReviewSummary } from '../../supabase/functions/_shared/catalog-types'
import Brand from '../components/Brand'
import GenreFilter from '../components/GenreFilter'
import { genreKey, genreOptions, matchesGenre } from '../lib/genres'
import CategoryIcon from '../components/CategoryIcon'
import { MemberAvatar } from '../components/MemberIdentity'
import RecommendationForm from '../components/RecommendationForm'
import { decodeHtmlEntities } from '../lib/decodeHtmlEntities'
import { loadSteamReviews } from '../services/catalogService'
import { RECOMMENDATION_CATEGORY_OPTIONS, type RecommendationCategory } from '../lib/recommendationCategories'
import { getSafeExternalHref } from '../lib/eventHelpers'
import {
  loadLegacyRecommendationGenres,
  loadRecommendationMembers,
  loadRecommendations,
  setRecommendationVote,
  type Recommendation,
  type RecommendationVote,
} from '../services/recommendationService'
import type { ProposalAuthor } from '../types/calendar'
import './RecommendationsPage.css'

const recommendationGroupOrder = [
  ...RECOMMENDATION_CATEGORY_OPTIONS.filter(({ value }) => value === 'game'),
  ...RECOMMENDATION_CATEGORY_OPTIONS.filter(({ value }) => value !== 'game'),
]

const voteLabels = { like: 'Me gusta', dislike: 'No me gusta' }
const voteIcons = { like: ThumbsUp, dislike: ThumbsDown }
const voteOptions = ['like', 'dislike'] as const
const unknownMember = { display_name: 'Miembro', avatar_url: null, color: null }

const steamScoreLabels = [
  '', 'Extremadamente negativas', 'Muy negativas', 'Negativas', 'Mayormente negativas',
  'Variadas', 'Mayormente positivas', 'Positivas', 'Muy positivas', 'Extremadamente positivas',
]
const reviewNumber = new Intl.NumberFormat('es-CL')
const ratingNumber = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 1 })

function RecommendationCard({ item, userId, members, onVote, onEdit }: {
  item: Recommendation
  userId: string
  members: ReadonlyMap<string, ProposalAuthor>
  onVote: (id: string, vote: RecommendationVote | null) => void
  onEdit: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [brokenImage, setBrokenImage] = useState<string>()
  const [steam, setSteam] = useState<{ appId: string; reviews: SteamReviewSummary | null }>()
  const myVote = item.recommendation_votes.find((vote) => vote.user_id === userId)?.vote
  const author = (item.created_by && members.get(item.created_by)) || unknownMember
  const authorLabel = 'Recomendó ' + author.display_name
  const link = getSafeExternalHref(item.external_url)
  const isGame = item.category === 'game'
  const provider = isGame ? 'steam' : item.category === 'manga' ? 'mal' : 'tmdb'
  const coverUrl = brokenImage !== item.cover_url && isCatalogImage(provider, item.cover_url) ? item.cover_url : null
  const appId = isGame ? (
    link?.match(/^https?:\/\/store\.steampowered\.com\/app\/(\d+)(?:[/?#]|$)/i)?.[1] ??
    (coverUrl ?? item.cover_url)?.match(/\/apps\/(\d+)\//)?.[1]
  ) : undefined
  const reviews = steam?.appId === appId ? steam?.reviews : null

  useEffect(() => {
    if (!appId) return
    let active = true
    void loadSteamReviews(appId).then(({ reviews }) => {
      if (active) setSteam({ appId, reviews })
    }).catch(() => {})
    return () => { active = false }
  }, [appId])

  async function castVote(vote: RecommendationVote) {
    if (saving) return
    const next = myVote === vote ? null : vote
    setSaving(true)
    setError('')
    try {
      await setRecommendationVote(item.id, userId, next)
      onVote(item.id, next)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo guardar tu voto.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <article className="recommendation-card">
      <div className={`recommendation-card__cover${isGame ? ' is-game' : ''}`}>
        {isGame && coverUrl && <img className="recommendation-card__game-backdrop" src={coverUrl} alt=""
          loading="lazy" />}
        <div className="recommendation-card__artwork">
          {coverUrl ? <img src={coverUrl} alt="" loading="lazy" onError={() => setBrokenImage(coverUrl)} />
            : <CategoryIcon category={item.category} size={27} />}
        </div>
        {reviews && <div className="recommendation-card__steam">
          <small>Steam</small>
          <strong>{steamScoreLabels[reviews.score] || reviews.label}</strong>
          <small>{reviewNumber.format(reviews.total)} reseñas</small>
          <small>{Math.round(reviews.positive / reviews.total * 100)} % positivas</small>
        </div>}
      </div>
      <div className="recommendation-card__body">
        <div>
          <h3>{item.title}</h3>
          <p>{isGame ? decodeHtmlEntities(item.description) : item.description}</p>
        </div>
        <div className="recommendation-card__reason">
          <h4>Por qué se recomienda</h4>
          <p>{item.reason}</p>
        </div>
        {error && <p role="alert" className="agenda-inline-message agenda-inline-message--error">{error}</p>}
        <footer className="recommendation-card__footer">
          {item.created_by === userId && <button type="button" onClick={onEdit} disabled={saving}
            className="agenda-icon-button" aria-label="Editar recomendación" title="Editar recomendación"><Pencil size={16} /></button>}
          {link && <a href={link} target="_blank" rel="noopener noreferrer" className="agenda-icon-button"
            aria-label="Abrir enlace de referencia" title="Abrir enlace de referencia"><ExternalLink size={16} /></a>}
          {voteOptions.map((option) => {
            const Icon = voteIcons[option]
            return (
              <button type="button" className={`agenda-icon-button recommendation-vote is-${option}`}
                key={option} aria-label={voteLabels[option]} title={voteLabels[option]}
                aria-pressed={myVote === option} disabled={saving} onClick={() => void castVote(option)}>
                <Icon size={17} />
              </button>
            )
          })}
          <div className="recommendation-card__author">
            {item.author_rating != null && (
              <strong className="recommendation-card__rating" aria-label={`Valoración de quien recomienda: ${ratingNumber.format(item.author_rating)} de 10`}>
                {ratingNumber.format(item.author_rating)}/10
              </strong>
            )}
            <span role="img" aria-label={authorLabel} title={authorLabel}><MemberAvatar member={author} /></span>
          </div>
        </footer>
      </div>
      {item.recommendation_votes.length > 0 && (
        <ul className="recommendation-card__voters" aria-label="Votos de los miembros">
          {item.recommendation_votes.map(({ user_id, vote }) => {
            const member = members.get(user_id) ?? unknownMember
            const label = member.display_name + ' · ' + voteLabels[vote]
            const Icon = voteIcons[vote]
            return (
              <li key={user_id} className={`recommendation-vote is-${vote}`} title={label}>
                <span role="img" aria-label={label}><MemberAvatar member={member} size="small" /></span>
                <Icon size={14} aria-hidden="true" />
              </li>
            )
          })}
        </ul>
      )}
    </article>
  )
}

export default function RecommendationsPage({ userId }: { userId: string }) {
  const [items, setItems] = useState<Recommendation[]>([])
  const [members, setMembers] = useState<ReadonlyMap<string, ProposalAuthor>>(new Map())
  const [genreFilter, setGenreFilter] = useState('')
  const [legacyGenres, setLegacyGenres] = useState<Record<string, string[]>>({})
  const [filter, setFilter] = useState<RecommendationCategory | 'all'>('all')
  const [editor, setEditor] = useState<Recommendation | 'new' | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    void Promise.all([loadRecommendations(), loadRecommendationMembers()]).then(([recommendations, roster]) => {
      if (!active) return
      setItems(recommendations)
      setMembers(new Map(roster.map((member) => [member.id, member])))
      setLoading(false)
    }).catch((failure: unknown) => {
      if (!active) return
      setError(failure instanceof Error ? failure.message : 'No se pudieron cargar las recomendaciones.')
      setLoading(false)
    })
    return () => { active = false }
  }, [retry])

  useEffect(() => {
    if (filter === 'all') return
    const missing = items.filter((item) => item.category === filter && item.genres == null && !(item.id in legacyGenres))
    let active = true
    async function recover() {
      const recovered: Record<string, string[]> = {}
      for (let index = 0; index < missing.length && active; index += 3) {
        await Promise.all(missing.slice(index, index + 3).map(async (item) => {
          recovered[item.id] = await loadLegacyRecommendationGenres(item).catch(() => [])
        }))
      }
      if (active && missing.length) setLegacyGenres((previous) => ({ ...previous, ...recovered }))
    }
    void recover()
    return () => { active = false }
  }, [filter, items, legacyGenres])

  function updateVote(id: string, vote: RecommendationVote | null) {
    setItems((current) => current.map((item) => {
      if (item.id !== id) return item
      const votes = item.recommendation_votes.filter((entry) => entry.user_id !== userId)
      if (vote) votes.push({ user_id: userId, vote })
      return { ...item, recommendation_votes: votes }
    }))
  }

  const byCategory = new Map<RecommendationCategory, Recommendation[]>()
  for (const item of items) {
    const group = byCategory.get(item.category)
    if (group) group.push(item)
    else byCategory.set(item.category, [item])
  }
  const availableCategories = recommendationGroupOrder.filter(({ value }) => byCategory.has(value))
  const activeFilter = filter !== 'all' && byCategory.has(filter) ? filter : 'all'
  const genresFor = (item: Recommendation) => item.genres ?? legacyGenres[item.id] ?? []
  const genreChoices = activeFilter === 'all' ? [] : genreOptions((byCategory.get(activeFilter) ?? []).flatMap(genresFor))
  const selectedGenre = genreChoices.some((genre) => genreKey(genre) === genreFilter) ? genreFilter : ''

  return (
    <main className="agenda-app recommendations-page">
      <header className="recommendations-page__topbar">
        <Link to="/" className="agenda-brand" aria-label="Volver al inicio"><Brand /></Link>
        <Link className="agenda-back-link" to="/calendar"><ArrowLeft size={16} /> Calendario</Link>
      </header>
      <section className="recommendations-page__content" aria-labelledby="recommendations-title">
        <div className="recommendations-page__heading">
          <h1 id="recommendations-title">Recomendaciones</h1>
          <div className="recommendations-page__actions">
            <select className="recommendations-page__filter" aria-label="Filtrar por categoría"
              disabled={availableCategories.length === 0} value={activeFilter}
              onChange={(event) => {
                setFilter(event.target.value as RecommendationCategory | 'all')
                setGenreFilter('')
              }}>
              <option value="all">Todas las categorías</option>
              {availableCategories.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
            {genreChoices.length > 0 && <GenreFilter options={genreChoices} value={selectedGenre} onChange={setGenreFilter} />}
            <button type="button" className="agenda-primary-button recommendations-page__add"
              disabled={loading || Boolean(error)} onClick={() => setEditor('new')}><Plus size={17} /> Añadir recomendación</button>
          </div>
        </div>
        {loading && <p role="status">Cargando recomendaciones…</p>}
        {error && (
          <div>
            <p role="alert">{error}</p>
            <button className="agenda-secondary-button" type="button" onClick={() => {
              setLoading(true)
              setError('')
              setRetry((current) => current + 1)
            }}>Reintentar</button>
          </div>
        )}
        {!loading && !error && items.length === 0 && <p className="recommendations-page__empty">Aún no hay recomendaciones.</p>}
        {availableCategories.filter(({ value }) => activeFilter === 'all' || value === activeFilter)
          .map(({ value, label }) => (
            <section key={value} className="recommendations-group" data-category={value}
              aria-labelledby={'recommendations-category-' + value}>
              <div className="recommendations-group__row" tabIndex={0} role="group"
                aria-label={`Tarjetas de ${label}`}>
                <header className="recommendations-group__label">
                  <CategoryIcon category={value} size={27} />
                  <h2 id={'recommendations-category-' + value}>{label}</h2>
                </header>
                <div className="recommendations-grid">
                  {byCategory.get(value)?.filter((item) => matchesGenre(genresFor(item), selectedGenre)).map((item) => (
                    <RecommendationCard key={item.id} item={item} userId={userId} members={members}
                      onVote={updateVote} onEdit={() => setEditor({ ...item, genres: genresFor(item) })} />
                  ))}
                </div>
              </div>
            </section>
          ))}
      </section>
      {editor && <RecommendationForm item={editor === 'new' ? undefined : editor} onClose={() => setEditor(null)}
        onSaved={(item) => {
          setItems((current) => editor === 'new' ? [item, ...current] : current.map((row) => row.id === item.id ? item : row))
          if (activeFilter !== 'all') setFilter(item.category)
          setGenreFilter('')
          setEditor(null)
        }} onDeleted={(id) => {
          setItems((current) => current.filter((item) => item.id !== id))
          if (activeFilter !== 'all' && byCategory.get(activeFilter)?.length === 1) setFilter('all')
          setEditor(null)
        }} />}
    </main>
  )
}
