import tmdbLogo from '../assets/tmdb.svg'

export function AppCredits() {
  return (
    <details className="app-credits">
      <summary>Créditos</summary>
      <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer">
        <img src={tmdbLogo} width="72" alt="TMDB" />
      </a>
      <p lang="en">This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
    </details>
  )
}
