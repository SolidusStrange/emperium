# Contexto breve para continuar Agenda Social en otro chat

Estoy desarrollando **Agenda Social**, una aplicación privada para coordinar encuentros entre amigos. Usa React + TypeScript + Vite en frontend y Supabase (PostgreSQL, Auth, Storage pendiente y Edge Functions) como backend.

Lee primero `AGENDA_SOCIAL_TRASPASO.md` para el estado completo y `GUIA_PERSONALIZACION_CSS.md` para los estilos. También revisa la carpeta `src/` comentada.

## Ya funciona y está probado

- Cuentas privadas creadas por el administrador; no hay registro público.
- Contraseña temporal obligatoria al primer acceso.
- Administración de miembros: crear, listar, suspender, reactivar y restablecer contraseña.
- Calendario FullCalendar 7 con vistas mes/semana/día.
- Disponibilidad por intervalos horarios, guardada en `availability_slots`.
- Colores individuales de perfil y avatares/iniciales.
- Filtros para mostrar u ocultar miembros.
- Resaltado del día seleccionado y del día actual.
- Cálculo de coincidencias horarias de dos o más miembros. Prueba observada: 18:00–19:00 dos personas; 19:00–22:00 tres; 22:00–23:00 dos.
- Bandeja inferior consultando eventos aprobados sin fecha definitiva; todavía no se han implementado el formulario de propuesta ni la moderación de eventos.

## Decisiones funcionales

- Un solo grupo de amigos.
- La disponibilidad se registra por horas.
- Cualquier miembro aprobado podrá sugerir actividades.
- El administrador aprueba o rechaza las propuestas.
- Las propuestas aprobadas aparecen en la bandeja inferior, no como eventos fechados.
- Se podrán arrastrar al calendario para iniciar la coordinación.
- Una actividad podrá tener varias alternativas de fecha; los miembros votarán su disponibilidad.
- La alternativa con más participantes y quorum suficiente será la ganadora. En caso de empate, el creador o administrador resolverá.
- La asistencia definitiva es distinta de la disponibilidad previa.
- Zona horaria del proyecto: `America/Santiago`.

## Próxima tarea

Implementar el formulario **Añadir sugerencia**: título, descripción, categoría, enlace de referencia y portada. Comprimir la imagen en el navegador (WebP) y guardarla en Supabase Storage, almacenando su ruta en `events.cover_path`. Luego agregar moderación de eventos al panel administrativo y mostrar propuestas aprobadas en la bandeja inferior.

Después implementar drag and drop, alternativas de fecha, votos, quorum y programación final.

## Precauciones

- No volver a ejecutar migraciones 001–006 sin revisar el estado actual de Supabase.
- No ejecutar el borrador antiguo `006_calendar_backlog.sql`; la versión aplicada fue `006_calendar_coordination_fixed.sql`.
- Nunca exponer `service_role` / `sb_secret` en React ni en variables `VITE_`.
- La Edge Function administrativa se llama `admin-users` y está desplegada en Supabase; su código no forma parte de `src/`.
- No rehacer autenticación, disponibilidad ni coincidencias: ya funcionan y han sido probadas.
- El ZIP de código contiene solo `src/`; se integra en el repositorio existente que ya tiene `package.json`, `.env` y configuración Vite.
