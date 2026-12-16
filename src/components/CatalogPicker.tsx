import { useEffect, useId, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import type { CatalogItem, CatalogKind } from '../../supabase/functions/_shared/catalog-types'
import { categoryLabel } from '../lib/eventHelpers'
import { loadCatalogItem, searchCatalog } from '../services/catalogService'

function CatalogFacts({ item }: { item: CatalogItem }) {
  const facts = [
    item.originalTitle !== item.title && item.originalTitle,
    item.releaseDate, item.genres?.join(', '), item.runtime && (item.runtime + ' min'),
    item.developer?.join(', '), item.publisher?.join(', '), item.platforms?.join(', '),
  ].filter(Boolean)
  return facts.length > 0 && <small>{facts.join(' · ')}</small>
}

export default function CatalogPicker({ kind, disabled, selection, onSelect, onClear }: {
  kind: CatalogKind
  disabled: boolean
  selection: CatalogItem | null
  onSelect: (item: CatalogItem) => void
  onClear: () => void
}) {
  const fieldId = useId()
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<{ query: string; items?: CatalogItem[]; error?: string }>()
  const [details, setDetails] = useState<{ id: string; pending: boolean; error?: string }>()
  const request = useRef(0)
  const [preview, setPreview] = useState<CatalogItem>()
  const term = query.trim()
  const enabled = term.length >= 2 && !selection

  useEffect(() => {
    if (!enabled) return
    let active = true
    const timeout = window.setTimeout(async () => {
      try {
        const items = await searchCatalog(kind, term)
        if (active) setResult({ query: term, items })
      } catch (error) {
        if (active) setResult({ query: term, error: error instanceof Error ? error.message : 'No se pudo buscar.' })
      }
    }, 350)
    return () => {
      active = false
      clearTimeout(timeout)
    }
  }, [enabled, kind, term])

  useEffect(() => () => { request.current++ }, [])

  function select(item: CatalogItem) {
    onSelect(item)
    setDetails(undefined)
    setPreview(undefined)
    setQuery('')
    setResult(undefined)
  }

  async function choose(item: CatalogItem, previewOnly = false) {
    if (preview?.externalId === item.externalId) {
      if (!previewOnly) select(preview)
      return
    }
    const id = ++request.current
    setDetails({ id: item.externalId, pending: true })
    try {
      const full = await loadCatalogItem(kind, item.externalId)
      if (id !== request.current) return
      const resolved = { ...full, imageUrl: full.imageUrl ?? item.imageUrl, description: full.description ?? item.description }
      if (previewOnly) {
        setPreview(resolved)
        setDetails(undefined)
      } else {
        select(resolved)
      }
    } catch (error) {
      if (id === request.current) {
        setDetails({ id: item.externalId, pending: false, error: error instanceof Error ? error.message : 'No se pudieron cargar los detalles.' })
      }
    }
  }

  const items = result?.query === term ? result.items : undefined
  const message = result?.query !== term ? 'Buscando…' : result.error ?? (items?.length ? '' : 'No encontramos coincidencias.')
  const label = 'Buscar ' + (kind === 'manga' ? 'manga' : categoryLabel(kind).toLocaleLowerCase('es'))
  const placeholder = kind === 'game' ? 'Nombre del videojuego en Steam' : kind === 'manga' ? 'Título del manga' : 'Título o ID de IMDb'

  return (
    <section className="agenda-modal__field agenda-catalog">
      <label htmlFor={fieldId}><Search size={14} /> {label} <small>Opcional</small></label>
      {selection ? (
        <div className="agenda-catalog__selection">
          <div>
            <strong>{selection.title}</strong>
            <CatalogFacts item={selection} />
          </div>
          <button className="agenda-secondary-button" type="button" disabled={disabled} onClick={onClear}>Quitar selección</button>
        </div>
      ) : (
        <>
          <input
            id={fieldId} type="search" maxLength={100} value={query} disabled={disabled}
            placeholder={placeholder}
            onChange={(event) => {
              request.current++
              setDetails(undefined)
              setPreview(undefined)
              setResult(undefined)
              setQuery(event.target.value)
            }}
          />
          {enabled && message && <p className="agenda-empty-small" role="status">{message}</p>}
          {enabled && details?.error && <p className="agenda-inline-message agenda-inline-message--error" role="alert">{details.error} Puedes completar la propuesta manualmente.</p>}
          {enabled && details?.pending && <p className="agenda-empty-small" role="status">Cargando detalles…</p>}
          {enabled && items && items.length > 0 && (
            <ul className={kind === 'game' ? 'agenda-catalog__results is-steam' : 'agenda-catalog__results'}>
              {items.map((item) => (
                <li key={item.externalId}>
                  <button type="button" onClick={() => void choose(item)} disabled={disabled || details?.pending}>
                    {item.imageUrl && <img src={item.imageUrl} alt="" loading="lazy" />}
                    <span><strong>{item.title}</strong>{item.releaseDate && <small>{item.releaseDate.slice(0, 4)}</small>}
                      {item.description && <span className="agenda-catalog__description">{item.description}</span>}
                    </span>
                  </button>
                  {kind === 'game' && (preview?.externalId === item.externalId ? (
                    <div className="agenda-catalog__facts">
                      <CatalogFacts item={preview} />
                      {preview.description && <p>{preview.description}</p>}
                    </div>
                  ) : (
                    <button className="agenda-catalog__learn" type="button"
                      aria-label={'Ver ficha de ' + item.title} disabled={disabled || details?.pending}
                      onClick={() => void choose(item, true)}>Ver ficha</button>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
