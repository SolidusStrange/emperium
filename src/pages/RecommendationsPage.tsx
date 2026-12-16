import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ExternalLink, Plus, ThumbsDown, ThumbsUp } from 'lucide-react'
import { isCatalogImage } from '../../supabase/functions/_shared/catalog-types'
import Brand from '../components/Brand'
import CategoryIcon from '../components/CategoryIcon'
import { MemberAvatar } from '../components/MemberIdentity'
import RecommendationForm from '../components/RecommendationForm'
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

function RecommendationCard({ item, userId, members, onVote }: {
  item: Recommendation
  userId: string
  members: ReadonlyMap<string, ProposalAuthor>
  onVote: (id: string, vote: RecommendationVote | null) => void
}) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [brokenImage, setBrokenImage] = useState(false)
  const myVote = item.recommendation_votes.find((vote) => vote.user_id === userId)?.vote
  const author = (item.created_by && members.get(item.created_by)) || unknownMember
  const authorLabel = 'Recomendó ' + author.display_name
  const link = getSafeExternalHref(item.external_url)
  const coverUrl = !brokenImage && isCatalogImage(item.category === 'game' ? 'steam' : 'tmdb', item.cover_url) ? item.cover_url : null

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
      <div className="recommendation-card__cover">
        {coverUrl ? <img src={coverUrl} alt="" loading="lazy" onError={() => setBrokenImage(true)} />
          : <CategoryIcon category={item.category} size={27} />}
      </div>
      <div className="recommendation-card__body">
        <div>
          <small className="recommendation-card__category">{categoryLabel(item.category)}</small>
          <h2>{item.title}</h2>
          <p>{item.description}</p>
        </div>
        <div className="recommendation-card__reason">
          <h3>Por qué se recomienda</h3>
          <p>{item.reason}</p>
        </div>
        {error && <p role="alert" className="agenda-inline-message agenda-inline-message--error">{error}</p>}
        <footer className="recommendation-card__footer">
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
          <span className="recommendation-card__author" role="img" aria-label={authorLabel} title={authorLabel}>
            <MemberAvatar member={author} />
          </span>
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
  const [creating, setCreating] = useState(false)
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
            disabled={loading || Boolean(error)} onClick={() => setCreating(true)}><Plus size={17} /> Añadir recomendación</button>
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
          {items.map((item) => <RecommendationCard key={item.id} item={item} userId={userId} members={members} onVote={updateVote} />)}
        </div>
      </section>
      {creating && <RecommendationForm onClose={() => setCreating(false)} onCreated={(item) => {
        setItems((current) => [item, ...current])
        setCreating(false)
      }} />}
    </main>
  )
}
