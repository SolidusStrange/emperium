# Emperium

Emperium es una agenda privada para grupos de amigos. Sirve para proponer qué ver, jugar o hacer, encontrar un horario común y guardar un historial de los planes que se realizaron.

[Abrir Emperium](https://solidusstrange.github.io/emperium/) · [Guía de personalización CSS](GUIA_PERSONALIZACION_CSS.md)

## Qué se puede hacer

- **Compartir disponibilidad.** Cada miembro registra sus bloques en horario de Santiago. El calendario muestra un avatar por persona y día. Los horarios y las coincidencias se consultan en el panel lateral. La disponibilidad de los días anteriores se oculta de la vista.
- **Proponer actividades.** Las películas, las series y el anime se pueden buscar en TMDB. Los videojuegos se buscan en Steam. Las series y el anime admiten temporada y capítulo opcionales. Los datos rellenan un formulario editable que también admite carga manual y una portada propia. Las sugerencias se publican en la bandeja en cuanto se guardan.
- **Acordar una fecha.** Cualquier miembro activo puede arrastrar una sugerencia al día deseado, elegir una fecha desde **Programar** o retirar una sugerencia de la bandeja. Al abrir una votación, cada fecha propuesta aparece en amarillo. Todos los miembros activos pueden votar y la fecha más votada se elige sin exigir un mínimo de participación. La programación directa sigue disponible.
- **Consultar el historial.** Las actividades programadas entran al historial al terminar. En **Actividades realizadas**, cada miembro puede dar una nota del 1 al 10 y ver el promedio y las notas del grupo. Los administradores también pueden registrar funciones de cine que ya pasaron. Si está configurado el bot de Discord, se puede publicar una actividad programada y actualizar su mensaje.
- **Gestionar una comunidad privada.** Las cuentas se crean desde Administración. Los miembros habilitados cambian su contraseña temporal al ingresar y pueden recortar y ampliar su avatar desde el perfil.

## Cómo se construyó

La base fue una agenda de disponibilidad con cuentas privadas. Sobre ese calendario se incorporaron las propuestas y las votaciones. La búsqueda por catálogo reutiliza el mismo formulario de sugerencias. La bandeja compartida permite fijar fechas directamente y el historial reutiliza el estado de los eventos, de modo que una película pasada puede aparecer junto a las demás actividades del calendario.

La interfaz está hecha con componentes React y CSS propio. El navegador consulta a Supabase mediante la sesión del usuario y consume funciones de servidor para los catálogos y las operaciones administrativas. PostgreSQL conserva los datos y valida las transiciones de coordinación por medio de funciones y políticas de seguridad a nivel de fila (RLS). Las portadas y los avatares subidos se sirven desde buckets privados con URLs firmadas.

| Tecnología | Qué hace en Emperium |
| --- | --- |
| React, TypeScript y React Router | Componentes, tipos y navegación entre el acceso, el calendario y la administración. |
| Vite y CSS | Servidor de desarrollo, compilación estática y estilos mediante variables de tema. |
| FullCalendar 7 y Temporal | Vistas mensual, semanal y diaria, arrastre y manejo de fechas en `America/Santiago`. |
| Supabase Auth, PostgreSQL y Storage | Sesiones, perfiles, disponibilidad, calendario, votos, asistencia y archivos privados. |
| Supabase Edge Functions y Deno | Administración de cuentas, consultas a TMDB y Steam, y publicación en Discord. |
| GitHub Actions y GitHub Pages | Compilación y publicación del frontend al subir cambios a `main`. |

### Dónde está cada parte

| Ruta | Contenido |
| --- | --- |
| [`src/pages/`](src/pages/) y [`src/components/`](src/components/) | Pantallas, formularios, tarjetas y modales. |
| [`src/contexts/AuthContext.tsx`](src/contexts/AuthContext.tsx) | Sesión, perfil y estado de acceso. |
| [`src/services/`](src/services/) y [`src/lib/`](src/lib/) | Consultas, integraciones, imágenes y utilidades de fechas. |
| [`supabase/functions/`](supabase/functions/) | Funciones de servidor y adaptadores de catálogos. |
| [`supabase/migrations/`](supabase/migrations/) | Evolución de la base de datos y sus permisos. |
| [`.github/workflows/pages.yml`](.github/workflows/pages.yml) | Flujo automático de GitHub Pages con ejecución manual disponible. |

## Desarrollo local

Usa Node.js 24, la misma versión que utiliza el flujo de GitHub Actions. Crea `.env.local` en la raíz del repositorio con la URL y la clave pública del proyecto de Supabase.

```dotenv
VITE_SUPABASE_URL=https://TU_PROYECTO.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=TU_CLAVE_PUBLICA
```

```powershell
npm ci
npm run dev
```

Abre la URL de Vite, normalmente [localhost:5173](http://localhost:5173/). Usa `npm run lint` para revisar el código y `npm run build` para verificar TypeScript y generar `dist/`.

## Supabase y despliegue

### Base de datos

Esta copia contiene las migraciones **007 a 014**. Para empezar desde una base vacía, recupera primero las migraciones 001 a 006 del proyecto original, incluida `006_calendar_coordination_fixed.sql`. En un proyecto existente, revisa cuáles se aplicaron y ejecuta las pendientes en orden. Si usaste SQL Editor para las anteriores, reconcilia el historial antes de usar `supabase db push`.

| Migración | Cambio |
| --- | --- |
| 007 | Bucket privado de portadas. |
| 008 | Edición de lugar, quórum y cierre de votación. |
| 009 | Avatares, colores de perfiles y metadatos de catálogo. |
| 010 | Reglas de votos y alternativas. Permite archivar fechas vencidas conservando sus votos. |
| 011 | Estado de publicación en Discord e identificadores del mensaje. |
| 012 | Programación administrativa de películas y marcado de vistas. |
| 013 | Publicación directa en la bandeja, programación y retiro por miembros activos. Migra las sugerencias que esperaban aprobación. Aplica esta migración antes de desplegar el frontend que usa la bandeja compartida. |
| 014 | Cierre de votaciones sin mínimo y valoraciones únicas por miembro y actividad terminada. Aplica esta migración antes de desplegar el frontend con valoraciones. |

### Funciones e integraciones

Despliega las funciones desde la raíz del proyecto con Supabase CLI. La función `catalog` consulta TMDB para películas, series y anime, y Steam para videojuegos.

```powershell
supabase functions deploy admin-users --project-ref TU_PROJECT_REF
supabase functions deploy catalog --project-ref TU_PROJECT_REF
supabase functions deploy publish-discord --project-ref TU_PROJECT_REF
```

Guarda los secretos en **Supabase → Edge Functions → Secrets**. Las dos variables `VITE_*` son los valores públicos que el frontend recibe durante el build.

| Secreto | Qué habilita |
| --- | --- |
| `TMDB_READ_TOKEN` | Búsqueda de películas, series y anime por título o ID de IMDb mediante el **API Read Access Token** de TMDB. |
| `DISCORD_BOT_TOKEN` | Autenticación del bot que publica o edita el mensaje. |
| `DISCORD_CHANNEL_ID` | Canal predeterminado de la primera publicación. |

Steam Store consulta sus endpoints JSON para buscar títulos y obtener las fichas. El formulario manual sigue disponible si falla un proveedor. Para Discord, el bot necesita acceso al canal y permisos para enviar mensajes, embeds y archivos. Si Discord devuelve un resultado incierto en el primer envío, revisa el mensaje por su pie `Agenda Social · <UUID del evento>` antes de reintentar. [Secretos en Supabase](https://supabase.com/docs/guides/functions/secrets)

### Publicar en GitHub Pages

La sección **Votaciones** requiere la migración `018_member_polls.sql` en Supabase antes de publicar el frontend que la incluye. Desde el inicio, un administrador puede abrir **Votaciones** y habilitar la sección para los miembros aprobados. Al deshabilitarla, la ronda se conserva y se pausa la participación. Al cerrarla, se publican los resultados y se habilita la exportación a Excel.

La migración `019_collaborative_member_polls.sql` permite que un miembro aprobado edite el título y las opciones de una postulación abierta, y agregue opciones con enlaces. Los votos se conservan al editar y el historial muestra quién hizo cada cambio. La migración `020_delete_member_polls.sql` permite eliminar una postulación abierta con sus opciones, historial y votos.

### Película al azar

En **Pendientes por programar**, cualquier miembro activo puede proponer un horario en **Película al azar**. Cada persona elige una película pendiente y puede cambiar su elección hasta el sorteo. Varias personas pueden elegir la misma película y cada elección aporta una entrada. Con al menos dos películas distintas elegidas, cualquier miembro puede lanzar el gacha para programar la ganadora. Si la ronda llega a la hora propuesta sin sortearse, termina sin ganadora.

1. Aplica `029_movie_gacha.sql` y `030_movie_gacha_scheduler.sql` en Supabase. Aplica también `033_movie_gacha_group_choices.sql` antes de desplegar la función y el frontend con elecciones.
2. En **Vault**, crea el secreto `MOVIE_GACHA_PROJECT_URL` con la URL base de ese proyecto de Supabase. Genera un valor aleatorio y guárdalo como `MOVIE_GACHA_JOB_KEY` tanto en **Vault** como en los **Secrets** de Edge Functions.
3. Despliega la función desde el repo. La función comprueba la sesión de los miembros y autentica por separado el trabajo programado con `MOVIE_GACHA_JOB_KEY`.

   ```powershell
   supabase functions deploy notify-movie-gacha --project-ref TU_PROJECT_REF --no-verify-jwt
   ```

El gacha usa el mismo bot y canal de las votaciones de fecha, con mención a `@guild`. El trabajo `emperium-movie-gacha-notices` se ejecuta cada minuto para cerrar rondas vencidas y enviar avisos pendientes. [Programar Edge Functions en Supabase](https://supabase.com/docs/guides/functions/schedule-functions)

### Miembro de Emperium

Aplica `031_monthly_member_and_gacha_pool.sql` antes de publicar el frontend. Al lado de la cuenta regresiva, un administrador puede elegir al miembro del mes y ajustar su foto. El miembro elegido puede programar directamente una película pendiente y esta queda marcada con una estrella. La elección se puede usar una vez por mes de Santiago.

Aplica también `032_edit_pending_proposals.sql` para que el autor o un administrador editen sugerencias pendientes. El administrador puede marcar una película para un miembro. Si es el miembro destacado del mes, el título aparece debajo de su nombre. El tirador de cada tarjeta cambia el orden de la bandeja en el navegador y la portada se puede arrastrar al calendario.

1. En GitHub, guarda `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` en **Settings → Secrets and variables → Actions → Variables → Repository variables**.
2. En **Settings → Pages**, elige **GitHub Actions** como fuente. Cada push a `main` inicia **Publicar Emperium en GitHub Pages**. También puedes lanzar el flujo manualmente desde **Actions**.
3. En **Supabase → Authentication → URL Configuration**, configura la URL del sitio y las rutas de retorno de autenticación que uses.

El flujo obtiene la ruta base desde Pages y copia el HTML compilado a `404.html` para que las entradas directas a rutas como `/emperium/calendar` lleguen a React Router. Después de publicar, prueba iniciar sesión y recargar esa ruta. [Configurar GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
