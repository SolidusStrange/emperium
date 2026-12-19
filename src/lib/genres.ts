export function genreKey(genre: string) {
  return genre.trim().normalize('NFD').replace(/\p{Mark}/gu, '').toLocaleLowerCase('es')
}

export function genreOptions(genres: Iterable<string>): string[] {
  const labels = new Map<string, string>()
  for (const raw of genres) {
    if (typeof raw !== 'string') continue
    const genre = raw.trim()
    if (genre && !labels.has(genreKey(genre))) labels.set(genreKey(genre), genre)
  }
  return [...labels.values()].sort((a, b) => a.localeCompare(b, 'es'))
}

export function parseGenres(input: string): string[] {
  const genres = genreOptions(input.split(','))
  if (genres.length > 20 || genres.join(',').length > 600) {
    throw new Error('Ingresa hasta 20 géneros, con un máximo de 600 caracteres en total.')
  }
  return genres
}

export function matchesGenre(genres: readonly string[], selected: string) {
  return !selected || genres.some((genre) => genreKey(genre) === selected)
}
