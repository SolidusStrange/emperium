const changes = [
  { number: 33, date: '2026-12-28', summary: 'El grupo elige las películas antes de lanzar el gacha.' },
  { number: 32, date: '2026-12-27', summary: 'Anima el gacha y revela la película en una carta con portada y sinopsis.' },
  { number: 31, date: '2026-12-27', summary: 'Permite ordenar y editar pendientes y destaca la película del miembro del mes.' },
  { number: 30, date: '2026-12-27', summary: 'Destaca al Miembro de Emperium y reduce el gacha a cinco películas.' },
  { number: 29, date: '2026-12-26', summary: 'Agrega un gacha de películas pendientes con avisos por Discord.' },
  { number: 28, date: '2026-12-19', summary: 'Agrega filtros por género en actividades y recomendaciones.' },
  { number: 27, date: '2026-12-19', summary: 'Permite crear postulaciones sin opciones.' },
  { number: 26, date: '2026-12-16', summary: 'Agrega acceso a Recomendaciones desde Inicio.' },
  { number: 25, date: '2026-12-16', summary: 'Agrega una cuenta regresiva al calendario.' },
  { number: 24, date: '2026-12-16', summary: 'Muestra recomendaciones en filas desplazables.' },
  { number: 23, date: '2026-12-16', summary: 'Agrupa y filtra recomendaciones por categoría.' },
  { number: 22, date: '2026-12-16', summary: 'Permite al admin reenviar avisos de votación.' },
  { number: 21, date: '2026-12-16', summary: 'Avisa por Discord al abrir votaciones de fecha.' },
  { number: 20, date: '2026-12-16', summary: 'Agrega el changelog a Inicio.' },
  { number: 19, date: '2026-12-16', summary: 'Centra portadas y corrige texto de Steam.' },
  { number: 18, date: '2026-12-16', summary: 'Edita recomendaciones y suma Manga, notas y reseñas.' },
  { number: 17, date: '2026-12-16', summary: 'Agrega recomendaciones con votos.' },
  { number: 16, date: '2026-12-16', summary: 'Devuelve los miembros al minicalendario.' },
  { number: 15, date: '2026-12-15', summary: 'Simplifica la barra lateral del calendario.' },
  { number: 14, date: '2026-12-15', summary: 'Alinea fechas y muestra quién las publicó.' },
  { number: 13, date: '2026-12-15', summary: 'Permite borrar postulaciones y sus votos.' },
  { number: 12, date: '2026-12-15', summary: 'Permite editar votaciones entre miembros.' },
  { number: 11, date: '2026-12-15', summary: 'Agrega votaciones temporales.' },
  { number: 10, date: '2026-12-13', summary: 'Avisa al proponer actividades duplicadas.' },
  { number: 9, date: '2026-12-13', summary: 'Agrega temporadas y búsqueda de series y anime.' },
  { number: 8, date: '2026-12-12', summary: 'Agrega series, anime, capítulos y filtros.' },
  { number: 7, date: '2026-12-12', summary: 'Agrega el Buzón, notas decimales y comentarios.' },
  { number: 6, date: '2026-12-12', summary: 'Agrega votación sin quórum, historial y notas.' },
  { number: 5, date: '2026-12-12', summary: 'Comparte la bandeja y la programación.' },
  { number: 4, date: '2026-12-12', summary: 'Automatiza la publicación desde main.' },
  { number: 3, date: '2026-12-12', summary: 'Ajusta los ejemplos de los formularios.' },
  { number: 2, date: '2026-12-12', summary: 'Aclara los errores del catálogo y ajusta el acceso.' },
  { number: 1, date: '2026-12-12', summary: 'Primera versión de Emperium.' },
] as const

const formatDate = new Intl.DateTimeFormat('es-CL', {
  day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC',
})

export default function HomeChangelog() {
  return (
    <aside className="home-changelog" aria-labelledby="home-changelog-title">
      <h2 id="home-changelog-title">Changelog</h2>
      <ol reversed className="home-changelog__list" aria-labelledby="home-changelog-title" tabIndex={0}>
        {changes.map(({ number, date, summary }) => (
          <li key={number}>
            <span className="home-changelog__number">{number}.</span>
            <time dateTime={date}>{formatDate.format(new Date(date))}</time>
            <span>{summary}</span>
          </li>
        ))}
      </ol>
    </aside>
  )
}
