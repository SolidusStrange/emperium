import { genreKey } from '../lib/genres'

export default function GenreFilter({ options, value, onChange }: {
  options: readonly string[]
  value: string
  onChange: (genre: string) => void
}) {
  return (
    <select className="agenda-genre-filter" aria-label="Filtrar por género" value={value}
      onChange={(event) => onChange(event.target.value)}>
      <option value="">Todos los géneros</option>
      {options.map((genre) => <option key={genreKey(genre)} value={genreKey(genre)}>{genre}</option>)}
    </select>
  )
}
