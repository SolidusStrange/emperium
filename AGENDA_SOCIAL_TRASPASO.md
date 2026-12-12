# Agenda Social — documentación de traspaso

> Documento para continuar el desarrollo en otro chat. Describe el estado conocido del proyecto y lo que está pendiente. Está basado en el `src.zip` adjunto, las pruebas que se han realizado en esta conversación y las migraciones descritas por el usuario.

## 1. Resumen del proyecto

Agenda Social es una aplicación web privada para organizar encuentros entre un grupo de amigos. La aplicación combina:

- Calendario compartido con vistas mensual, semanal y diaria.
- Disponibilidad personal por intervalos horarios.
- Colores y avatares para reconocer a cada miembro.
- Detección de intervalos donde coinciden dos o más personas.
- Propuestas de películas, videojuegos, comidas y salidas.
- Moderación administrativa de propuestas.
- Coordinación de fechas alternativas mediante votaciones y quorum.
- Programación final de la actividad en el calendario.

La interfaz toma como referencia Google Calendar, pero agrega una bandeja inferior de propuestas sin fecha definitiva y un panel lateral para registrar disponibilidad.

## 2. Stack tecnológico

| Área | Tecnología |
|---|---|
| Frontend | React + TypeScript |
| Build/dev server | Vite |
| Base de datos | Supabase PostgreSQL |
| Autenticación | Supabase Auth |
| Acceso a datos | `@supabase/supabase-js` |
| Funciones de servidor | Supabase Edge Functions |
| Calendario | FullCalendar React 7, con subrutas de plugins |
| Iconos | `lucide-react` |
| Estilos | CSS propio, sin framework visual |
| Zona horaria funcional | `America/Santiago` |
| Hosting previsto | GitHub Pages |

Paquetes instalados durante la configuración del calendario:

```powershell
npm install @fullcalendar/react temporal-polyfill
```

El código importa los plugins desde `@fullcalendar/react/daygrid`, `@fullcalendar/react/timegrid` y `@fullcalendar/react/interaction`.

## 3. Cómo ejecutar el proyecto

Desde la raíz del proyecto completo (no desde la carpeta `src`):

```powershell
npm install
npm run dev
```

Compilación de producción:

```powershell
npm run build
```

El archivo `src.zip` entregado para esta documentación contiene solamente la carpeta `src` y sus assets. No incluye `package.json`, `package-lock.json`, `.env`, migraciones SQL ni el código de la Edge Function. Por eso el ZIP de código comentado de este paquete tampoco es un proyecto completo autónomo: se integra en el repositorio existente.

### Variables de entorno del frontend

El archivo `src/lib/supabase.ts` espera:

```env
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
```

La clave `service_role` / `sb_secret` **nunca** debe tener prefijo `VITE_` ni incluirse en el frontend. Las operaciones administrativas privilegiadas pertenecen a la Edge Function.

## 4. Estructura de `src`

```text
src/
├── assets/                 # Assets iniciales de Vite/React
├── contexts/
│   └── AuthContext.tsx     # Sesión, usuario y perfil global
├── lib/
│   └── supabase.ts         # Cliente público de Supabase
├── pages/
│   ├── AdminPage.tsx       # Administración de miembros
│   ├── AdminPage.css       # Estilos del panel administrativo
│   ├── AuthPages.tsx       # Login; incluye un registro legacy no expuesto
│   ├── CalendarPage.tsx    # Calendario, disponibilidad y coincidencias
│   ├── CalendarPage.css    # Tema oscuro y layout del calendario
│   └── ChangePassword.tsx  # Cambio obligatorio de contraseña temporal
├── services/
│   └── calendarService.ts  # Consultas/insert/delete de disponibilidad y datos
├── types/
│   └── calendar.ts         # Interfaces del calendario
├── App.tsx                 # Rutas y guards de navegación
├── App.css                 # Login, dashboard y pantallas de estado
├── index.css               # Estilos globales
└── main.tsx                # Entrada React + Router + AuthProvider
```

## 5. Arquitectura de autenticación y autorización

### Modelo de acceso

El grupo es privado. El registro público se desactivó en Supabase (`Allow new users to sign up` apagado). Los miembros se crean desde el panel administrativo.

Flujo de un miembro nuevo:

1. El administrador crea la cuenta desde `AdminPage`.
2. El navegador llama a la Supabase Edge Function `admin-users`.
3. La función crea al usuario en Supabase Auth con correo confirmado y contraseña temporal aleatoria.
4. El trigger de `auth.users` crea el perfil en `public.profiles`.
5. El perfil nuevo queda con `role = 'member'`, `membership_status = 'approved'` y `must_change_password = true`.
6. La contraseña temporal se muestra una sola vez en el panel; debe enviarse al miembro por un canal privado.
7. Al iniciar sesión, `AuthContext` recupera el perfil.
8. Si `must_change_password = true`, la aplicación redirige a `/change-password`.
9. `ChangePassword.tsx` llama a `supabase.auth.updateUser({ password })`.
10. El trigger SQL `on_auth_password_changed` actualiza `must_change_password` a `false`.
11. El usuario puede abrir el calendario si además está `approved`.

### Estados del perfil

`Profile` contiene, entre otros, estos campos:

- `id`
- `display_name`
- `avatar_url`
- `avatar_path`
- `color`
- `role`: `admin` o `member`
- `membership_status`: `pending`, `approved`, `rejected` o `suspended`
- `must_change_password`: boolean

La aplicación bloquea el acceso a miembros suspendidos o rechazados. Los usuarios con contraseña temporal no pueden acceder al calendario ni a las operaciones normales hasta cambiarla.

### Supabase Edge Function `admin-users`

La función está desplegada en Supabase; no está dentro del ZIP `src`. El frontend utiliza estas acciones:

- `list`
- `create`
- `suspend`
- `reactivate`
- `reset_password`

La función valida el JWT del solicitante y su perfil administrador en servidor. La cuenta admin no se puede suspender ni restablecer desde el panel de miembros.

En la función se utiliza una credencial privilegiada del lado servidor. No copiarla a `src`, ni a `.env` con prefijo `VITE_`, ni a GitHub.

Se ejecutó este permiso SQL para permitir al cliente administrativo listar perfiles:

```sql
GRANT SELECT ON TABLE public.profiles TO service_role;
```

La verificación con `has_table_privilege('service_role', 'public.profiles', 'SELECT')` devolvió `true`.

## 6. Historial de migraciones de base de datos

Las migraciones se ejecutaron manualmente en Supabase SQL Editor. Los archivos SQL no están incluidos en `src.zip`.

| Migración | Función conocida |
|---|---|
| `001` | Esquema base y tablas principales del proyecto. |
| `002` | Políticas RLS y lógica adicional de acceso/relaciones. |
| `003_temporary_password_flow.sql` | Campo `must_change_password`, trigger de cambio de contraseña y protección de acceso mientras se usa una clave temporal. |
| `004_admin_created_users_approved.sql` | Intención de aprobar por defecto los perfiles creados por administración. La primera versión no lo hacía explícitamente en `handle_new_user()`. |
| `005_fix_handle_new_user.sql` | Corrección de `handle_new_user()`: inserta expresamente `role='member'`, `membership_status='approved'` y `must_change_password=true`. |
| `006_calendar_coordination_fixed.sql` | Colores persistentes de perfiles y campos para eventos sin fecha, coordinación y votaciones. Esta es la versión final corregida que el usuario ejecutó. |

**No ejecutar el borrador anterior `006_calendar_backlog.sql`.** El usuario ejecutó la versión `006_calendar_coordination_fixed.sql`.

### Tablas conocidas

El editor de Supabase mostró estas seis tablas públicas:

- `profiles`
- `events`
- `availability_slots`
- `event_date_options`
- `date_option_votes`
- `event_responses`

Todas tenían RLS activado en la comprobación inicial.

### Disponibilidad

`availability_slots` registra bloques personales con campos conocidos:

- `id`
- `user_id`
- `starts_at`
- `ends_at`
- `note`
- `created_at`
- `updated_at`

Los intervalos se guardan como timestamps con zona horaria.

### Eventos y coordinación

La tabla `events` contiene, entre otros, los campos `starts_at`, `ends_at`, `schedule_state`, `coordination_status`, `voting_closes_at`, `status`, `quorum`, `cover_path`, `title`, `description`, `category` y `location`.

Tras la migración 006, `starts_at` y `ends_at` permiten `NULL`, de modo que una propuesta puede existir sin fecha definitiva.

Estados definidos en el frontend:

- Aprobación (`status`): `pending_approval`, `approved`, `rejected`, `cancelled`, `completed` (los componentes consultan principalmente `approved`).
- Programación (`schedule_state`): `unscheduled` o `scheduled`.
- Coordinación (`coordination_status`): `not_started`, `voting`, `no_quorum`, `finalized`.

Las opciones de fecha se guardan en `event_date_options`; los votos de disponibilidad por alternativa en `date_option_votes`; y la respuesta de asistencia en `event_responses`.

## 7. Estado actual del calendario

`CalendarPage.tsx` ya tiene:

- Vistas mensual, semanal y diaria de FullCalendar.
- Mini calendario lateral para cambiar de fecha.
- Navegación Hoy / anterior / siguiente.
- Filtros para mostrar/ocultar disponibilidad por miembro.
- Colores asignados a perfiles desde la base de datos.
- Avatares o iniciales en los bloques de disponibilidad.
- Panel derecho para registrar disponibilidad por fecha, hora de inicio, hora de término y nota.
- Listado de los horarios propios para el día elegido, con eliminación.
- Resaltado visual del día seleccionado y del día actual.
- Bandeja inferior para mostrar eventos aprobados sin fecha definitiva.
- Cálculo de intervalos coincidentes entre miembros.

### Cómo se calculan las coincidencias

`findAvailabilityOverlaps()` toma los horarios visibles del día, obtiene todos los límites de inicio y término, divide el tiempo en segmentos, y determina qué usuarios cubren cada segmento. Devuelve solo segmentos con al menos dos usuarios y une segmentos contiguos cuando el grupo de usuarios es el mismo.

La prueba compartida realizada mostró estos intervalos:

- 18:00–19:00: 2 personas.
- 19:00–22:00: 3 personas.
- 22:00–23:00: 2 personas.

El cálculo respeta los filtros de miembros de la barra lateral.

### Zona horaria

El calendario está configurado para `America/Santiago`. `dateKey()` utiliza `Intl.DateTimeFormat(...).formatToParts()` con esa zona para construir la fecha de selección.

### Datos cargados por `calendarService.ts`

`loadCalendarData()` consulta en paralelo:

1. Miembros aprobados con `must_change_password = false`.
2. Disponibilidad que se cruza con el rango visible.
3. Eventos aprobados con `schedule_state = 'scheduled'` dentro del rango.
4. Eventos aprobados con `schedule_state = 'unscheduled'` para la bandeja inferior.

La disponibilidad se filtra además para no representar usuarios que no están en la lista de miembros activos.

## 8. Estado probado por el usuario

Se verificó en el navegador y/o en Supabase:

- Login del administrador y recuperación de su perfil.
- Creación de miembros desde el panel.
- Generación de contraseña temporal y cambio obligatorio.
- Cambio de contraseña y actualización de `must_change_password`.
- Listado de miembros.
- Suspender, reactivar y restablecer contraseña.
- Que el restablecimiento de contraseña no reactive por sí solo una cuenta suspendida.
- Asignación de colores distintos a perfiles existentes.
- Guardado y lectura de disponibilidad desde `availability_slots`.
- Visualización simultánea de disponibilidad de distintas cuentas.
- Detección de intervalos coincidentes.
- Selección visual de día en FullCalendar.

La prueba de disponibilidad utilizó, como ejemplo, un día donde una cuenta estaba disponible 18:00–23:00, otra 18:00–23:00 y una tercera 19:00–22:00.

## 9. Correcciones de estilo incluidas en este paquete

Al documentar el CSS se detectó que el bloque de estilos `.agenda-overlaps` estaba anidado dentro de `@media (max-width: 620px)`. En escritorio las coincidencias aparecían sin su layout previsto. En el código comentado, esos estilos se movieron fuera del media query para que se apliquen en escritorio y móvil.

También se sacaron `.password-note` y el espacio de icono/texto de `.secondary-button` fuera del media query de 480px en `App.css`, para que se apliquen en todos los tamaños.

Son ajustes de ubicación de CSS; no cambian la lógica de autenticación ni la lógica de disponibilidad.

## 10. Pendiente de desarrollo

La siguiente etapa acordada es el módulo de propuestas de actividades.

### Propuestas

Formulario que cualquier miembro aprobado pueda utilizar para crear sugerencias con:

- Título.
- Descripción.
- Categoría: película, videojuego, comida, salida u otra.
- Imagen/portada.
- Enlace de referencia opcional.

La imagen deberá redimensionarse/comprimirse en el navegador (preferentemente WebP) y almacenarse en Supabase Storage. `events.cover_path` existe para registrar la ruta de almacenamiento.

La propuesta nueva quedaría pendiente de aprobación administrativa. Actualmente `AdminPage` administra miembros, no moderación de eventos.

### Bandeja inferior y drag and drop

Las propuestas aprobadas y no programadas aparecerán en la bandeja inferior. Se quiere arrastrar una tarjeta a un día del calendario; el drop abrirá o completará un formulario para hora, duración, lugar y alternativas de fecha.

En dispositivos pequeños debe existir también una acción táctil/botón «Programar», porque el drag and drop puede resultar incómodo.

### Votaciones y programación

- Una actividad podrá tener varias alternativas en `event_date_options`.
- Cada miembro votará disponibilidad en `date_option_votes`.
- El quorum se configurará por evento.
- Al cerrar la votación ganará la alternativa con más participantes que estén disponibles y que alcance el quorum.
- Si ninguna alternativa alcanza quorum, el evento quedará en estado `no_quorum` y seguirá requiriendo coordinación.
- Si hay empate, el creador o el administrador deberá resolverlo manualmente.
- La alternativa ganadora define la fecha final; las alternativas perdedoras dejan de mostrarse como opciones activas, pero se debe conservar historial.
- Una vez programado, la asistencia se registrará por separado en `event_responses`. Estar disponible no equivale a confirmar asistencia.

### Otras mejoras posteriores

- Portadas reales desde Supabase Storage (ahora `cover_path` todavía no se representa como imagen pública en la tarjeta).
- Realtime para actualizar cambios sin pulsar Actualizar.
- Mejoras visuales en la lista de coincidencias y sus espaciados.
- Adaptación de layout para móvil/tablet.
- Publicación del frontend en GitHub Pages. No hay dominio propio.
- Google OAuth no es prioritario; el modelo actual es de cuentas creadas por el administrador.

## 11. Guía rápida: qué archivo modificar

| Quiero cambiar… | Archivo principal |
|---|---|
| Fondo y tipografía global | `src/index.css` |
| Login, cambio de clave, dashboard y botones comunes | `src/App.css` |
| Panel de administración | `src/pages/AdminPage.css` |
| Calendario, colores, columnas, selección y bandeja | `src/pages/CalendarPage.css` |
| Estructura de rutas y accesos | `src/App.tsx` |
| Carga/guardado de disponibilidad | `src/services/calendarService.ts` y `src/pages/CalendarPage.tsx` |
| Campos/tipos de calendario | `src/types/calendar.ts` |
| Sesión y perfil | `src/contexts/AuthContext.tsx` |

Para una guía más detallada de colores, tamaños, clases y breakpoints, consultar `GUIA_PERSONALIZACION_CSS.md`.

## 12. Reglas para continuar en otro chat

1. Leer este documento y revisar el `src` adjunto antes de proponer cambios.
2. No recrear ni volver a ejecutar migraciones 001–006 sin inspeccionar primero el estado actual de Supabase.
3. No exponer `service_role` / `sb_secret` en React ni en variables `VITE_`.
4. Mantener la zona horaria `America/Santiago`.
5. Mantener separados disponibilidad personal, voto por alternativa y confirmación de asistencia.
6. No considerar terminado el módulo de propuestas: el calendario muestra ahora una bandeja vacía porque aún no hay formulario de sugerencias/moderación de eventos.
7. Los cambios de código deben respetar el código ya probado y preferir entregas por archivo o ZIP con instrucciones claras.

---

## Prompt para iniciar el siguiente chat

Estoy continuando el proyecto Agenda Social. Adjunto `AGENDA_SOCIAL_TRASPASO.md`, `GUIA_PERSONALIZACION_CSS.md` y la carpeta `src` comentada. Lee primero la documentación y el código antes de cambiar nada. El sistema ya tiene autenticación privada, administración de miembros, calendario mensual/semanal/diario, disponibilidad por horario y coincidencias de disponibilidad. La siguiente etapa acordada es crear propuestas de actividades con imágenes, moderación administrativa y su aparición en la bandeja inferior; después implementaremos drag and drop, alternativas de fecha, votaciones, quorum y programación final. Conserva las decisiones y pruebas descritas en la documentación y no rehagas funcionalidades ya implementadas.
