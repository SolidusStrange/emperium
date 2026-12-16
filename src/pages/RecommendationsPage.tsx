import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ExternalLink, Pencil, Plus, ThumbsDown, ThumbsUp } from 'lucide-react'
import { isCatalogImage, type SteamReviewSummary } from '../../supabase/functions/_shared/catalog-types'
import Brand from '../components/Brand'
import CategoryIcon from '../components/CategoryIcon'
import { MemberAvatar } from '../components/MemberIdentity'
import RecommendationForm from '../components/RecommendationForm'
import { decodeHtmlEntities } from '../lib/decodeHtmlEntities'
import { loadSteamReviews } from '../services/catalogService'
import { categoryLabel, getSafeExternalHref } from '../lib/eventHelpers'
import {
  loadRecommendationMembers,
  loadRecommendations,
  setRecommendationVote,
  type Recommendation,
  type RecommendationVote,
} from '../services/recommendationService'
import type { ProposalAuthor } from '../types/calendar'
import './RecommendationsPage.css'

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
            : <CategoryIcon category={item.category === 'manga' ? 'anime' : item.category} size={27} />}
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
          <small className="recommendation-card__category">{item.category === 'manga' ? 'Manga' : categoryLabel(item.category)}</small>
          <h2>{item.title}</h2>
          <p>{isGame ? decodeHtmlEntities(item.description) : item.description}</p>
        </div>
        <div className="recommendation-card__reason">
          <h3>Por qué se recomienda</h3>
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

  function updateVote(id: string, vote: RecommendationVote | null) {
    setItems((current) => current.map((item) => {
      if (item.id !== id) return item
      const votes = item.recommendation_votes.filter((entry) => entry.user_id !== userId)
      if (vote) votes.push({ user_id: userId, vote })
      return { ...item, recommendation_votes: votes }
    }))
  }

  return (
    <main className="agenda-app recommendations-page">
      <header className="recommendations-page__topbar">
        <Link to="/" className="agenda-brand" aria-label="Volver al inicio"><Brand /></Link>
        <Link className="agenda-back-link" to="/calendar"><ArrowLeft size={16} /> Calendario</Link>
      </header>
      <section className="recommendations-page__content" aria-labelledby="recommendations-title">
        <div className="recommendations-page__heading">
          <h1 id="recommendations-title">Recomendaciones</h1>
          <button type="button" className="agenda-primary-button recommendations-page__add"
            disabled={loading || Boolean(error)} onClick={() => setEditor('new')}><Plus size={17} /> Añadir recomendación</button>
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
        <div className="recommendations-grid">
          {items.map((item) => <RecommendationCard key={item.id} item={item} userId={userId} members={members} onVote={updateVote} onEdit={() => setEditor(item)} />)}
        </div>
      </section>
      {editor && <RecommendationForm item={editor === 'new' ? undefined : editor} onClose={() => setEditor(null)}
        onSaved={(item) => {
          setItems((current) => editor === 'new' ? [item, ...current] : current.map((row) => row.id === item.id ? item : row))
          setEditor(null)
        }} onDeleted={(id) => {
          setItems((current) => current.filter((item) => item.id !== id))
          setEditor(null)
        }} />}
    </main>
  )
}
