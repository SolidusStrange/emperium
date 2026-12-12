# Emperium

Agenda privada para coordinar actividades de un grupo. Combina React, TypeScript y FullCalendar 7 con Supabase Auth, PostgreSQL, Storage y Edge Functions. Las fechas del calendario y de Discord se muestran en `America/Santiago`.

## Desarrollo local

Configura `.env.local` con los valores públicos del proyecto:

| Variable | Uso |
| --- | --- |
| `VITE_SUPABASE_URL` | URL del proyecto Supabase |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Clave pública del proyecto |

```powershell
npm ci
npm run dev
npm run lint
npm run build
```

Las cuentas se crean en Administración. El acceso al calendario requiere una membresía aprobada y el cambio inicial de contraseña. Los avatares se administran desde el perfil. Los colores existentes se conservan y la base asigna colores pastel a los perfiles sin color.

## Despliegue

### 1. Verifica el esquema de Supabase

La carpeta local incluye las migraciones 007–012. Para aplicarlas, el proyecto de destino debe tener el esquema previo 001–006 y la versión `006_calendar_coordination_fixed.sql`. El archivo 006 no está en esta copia. Recupera el original antes de preparar un entorno vacío.

Consulta el inventario del proyecto de destino desde SQL Editor:

```sql
select
  to_regprocedure('public.finalize_event_date_voting(uuid,uuid)') as cierre,
  to_regprocedure('public.update_event_coordination_settings(uuid,text,integer,timestamptz)') as configuracion;

select id, public from storage.buckets where id in ('event-covers', 'member-avatars');

select tablename, policyname, cmd, permissive
from pg_policies
where schemaname = 'public'
  and tablename in ('profiles', 'events', 'event_date_options', 'date_option_votes', 'event_responses')
order by tablename, policyname;
```

| Migración | Cambio |
| --- | --- |
| `007_event_covers_storage.sql` | Existente. Bucket privado de portadas subidas por miembros. |
| `008_coordination_settings_rpc.sql` | Existente. RPC para lugar, quórum y cierre de la votación. Si falta en el inventario, se debe aplicar antes de continuar. |
| `009_member_identity_catalog.sql` | Paleta y asignación de colores, bucket privado de avatares, metadatos de catálogo y URL externa de portada. |
| `010_coordination_guards.sql` | Políticas restrictivas para votos y alternativas. Impide programar fechas vencidas y permite archivarlas con sus votos intactos. Conserva las políticas de propuestas y asistencia del esquema existente. |
| `011_discord_publication.sql` | Protege los identificadores y la reserva de publicación. Concede al rol de servicio acceso a las columnas que usa la Edge Function. |
| `012_admin_movie_scheduling.sql` | Programación directa de películas por una cuenta administradora. Una fecha pasada queda registrada como vista, y las funciones terminadas pueden marcarse o desmarcarse desde su detalle. |

Aplica en orden los archivos que falten. Si las anteriores se aplicaron manualmente desde SQL Editor, continúa con ese método o reconcilia el historial de migraciones antes de usar `supabase db push`. Prueba en un proyecto de ensayo antes de publicar el frontend porque las consultas nuevas necesitan las columnas de 009 y 011.

El inventario compartido del proyecto confirma el esquema de coordinación de 006 y el bucket de 007. En esa base están pendientes 008–011. La 009 reutiliza la función y el trigger existente `profiles_assign_color`. Si usas el SQL consolidado para ejecutar 008–011 en una sola transacción, ese paso sustituye la ejecución individual de esos cuatro archivos.

### 2. Configura y despliega las funciones

Configura estos secretos desde el panel de Supabase o con un archivo privado para `supabase secrets set --env-file`. Las funciones reciben las variables de entorno estándar `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` del entorno de Supabase. La clave privilegiada solo se usa en servidor.

| Secreto | Uso |
| --- | --- |
| `TMDB_READ_TOKEN` | Token de lectura API de TMDB. La propuesta manual queda disponible si falta el token. |
| `DISCORD_BOT_TOKEN` | Token del bot existente. |
| `DISCORD_CHANNEL_ID` | Canal de publicación inicial. El canal se conserva para las ediciones del mensaje original. |

```powershell
supabase functions deploy admin-users --project-ref TU_PROJECT_REF
supabase functions deploy catalog --project-ref TU_PROJECT_REF
supabase functions deploy publish-discord --project-ref TU_PROJECT_REF
```

En Discord, el bot existente requiere acceso al canal y los permisos **Send Messages**, **Embed Links** y **Attach Files**. Desde un evento aprobado, programado y con coordinación finalizada, su creador o un administrador puede publicar o actualizar el embed. La portada privada se adjunta como copia al canal. Antes de publicar, comprueba que el canal tenga la audiencia prevista.

Si el primer envío queda pendiente de revisión por una respuesta incierta de Discord, busca en el canal un embed con pie `Agenda Social · <UUID del evento>`. Si existe, conserva el `discord_channel_id`, registra su ID en `discord_message_id` y limpia `discord_publish_claim` en la fila. Si confirmas que el mensaje no se creó y la solicitud terminó, limpia `discord_publish_claim` y `discord_channel_id` antes de reintentar. La reserva persistente impide que una respuesta incierta genere un segundo mensaje.

### 3. Publica el frontend en GitHub Pages

1. Sube el proyecto a un repositorio de GitHub con el archivo `.github/workflows/pages.yml` en su rama principal.
2. En **Settings → Secrets and variables → Actions → Variables**, crea `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` con los valores públicos del proyecto. Los secretos de Discord y TMDB se configuran en Supabase.
3. En **Settings → Pages → Build and deployment**, selecciona **GitHub Actions**. En la pestaña **Actions**, abre **Publicar Emperium en GitHub Pages** y pulsa **Run workflow**. El flujo es manual y obtiene la ruta base de Pages, incluso si el repositorio se llama distinto o usa un dominio propio.
4. En Supabase **Authentication → URL Configuration**, ajusta **Site URL** a la URL que devuelva Pages y agrega las rutas de retorno de autenticación que uses. Confirma que puedes entrar con una cuenta aprobada y recargar `/calendar` directamente.

GitHub Pages sirve el frontend. La membresía, las sesiones y el acceso a los datos siguen bajo Supabase y sus políticas RLS. GitHub Pages tiene sus propias reglas de visibilidad según el plan y el repositorio. [Configurar GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

Para comprobar en local el build de un sitio de proyecto, usa:

```powershell
npm run build -- --base=/agenda-social/
npm run preview
```

El flujo copia `dist/index.html` a `dist/404.html` para que las entradas por ruta directa lleguen al router de React. [Despliegue de Vite en GitHub Pages](https://vite.dev/guide/static-deploy.html#github-pages)

## Películas y avatares

En una película aprobada, abre **Programar** y elige fecha, hora y duración. Los administradores pueden usar **Forzar horario sin quórum** para fijar la función directamente. Si el horario completo ya pasó, la acción cambia a **Registrar como vista**. Las películas vistas aparecen en gris en el calendario y en el historial de la bandeja. Aplica la migración 012 una vez después de la 011 para activar estas acciones.

Desde **Cambiar avatar**, ajusta el encuadre arrastrando la imagen o con los controles de posición y zoom. El círculo muestra el recorte que se guardará en el bucket privado.

## Catálogos

- **Películas.** TMDB admite búsqueda por título o IMDb ID, y consulta la ficha al seleccionar un resultado. La sección Créditos del perfil incluye su logotipo y aviso. [Documentación de TMDB](https://developer.themoviedb.org/docs/finding-data)
- **Videojuegos.** Steam Store devuelve títulos y cápsulas con `storesearch`. La opción **Ver ficha** y la selección consultan `appdetails` para recuperar la fecha, el equipo, la descripción y las plataformas cuando están disponibles. La función consulta en español latinoamericano y región Chile, aplica un tiempo máximo y una caché breve. Los endpoints JSON de Store no tienen un contrato de soporte ni un límite público documentado por Valve. La API oficial `GetAppList` es paginada, requiere clave y no sustituye una búsqueda por título. [Referencia oficial de Steamworks](https://partner.steamgames.com/doc/webapi/IStoreService)
- **Portadas.** Una propuesta puede usar una imagen del proveedor o una subida comprimida a Storage. `catalog_image_url` y `cover_path` se almacenan por separado. El título, la descripción y el enlace se pueden editar antes de enviar a moderación.

## Verificación después del despliegue

Con una cuenta administradora y una cuenta miembro, comprueba el cambio inicial de contraseña, la carga del avatar, el flujo de propuesta manual y de catálogo, la moderación, la programación por arrastre y por botón, el quórum con empate, el cierre y la asistencia. Publica en un canal de prueba y vuelve a pulsar **Actualizar en Discord**. El ID de mensaje debe conservarse. Comprueba también que una cuenta suspendida o pendiente no pueda usar las funciones nuevas.

El repositorio no define un comando `npm test`. `npm run build` verifica TypeScript del frontend. Las Edge Functions se pueden verificar localmente con:

```powershell
deno check --node-modules-dir=none --no-lock supabase/functions/catalog/index.ts supabase/functions/publish-discord/index.ts supabase/functions/admin-users/index.ts
```

Los controles globales de color, radios, tipografía y espaciado están en `src/index.css`. Los hooks de estilo de FullCalendar 7 se aplican en `src/pages/CalendarPage.tsx` y usan las reglas de `src/pages/CalendarPage.css`.
