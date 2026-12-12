# Agenda Social — guía de personalización CSS

Esta guía acompaña el código comentado. Está pensada para modificar la apariencia sin cambiar la lógica de React o Supabase.

## 1. Dónde editar estilos

| Archivo | Qué controla |
|---|---|
| `src/index.css` | Fuente general, fondo base de la app, reset y foco de teclado. |
| `src/App.css` | Login, cambio de contraseña, dashboard, tarjetas y botones comunes. |
| `src/pages/AdminPage.css` | Panel administrativo de miembros, estados y acciones. |
| `src/pages/CalendarPage.css` | Tema oscuro, calendario, panel lateral, disponibilidad, coincidencias y bandeja inferior. |

## 2. Paleta del calendario

Al comienzo de `CalendarPage.css`, dentro de `.agenda-app`, se encuentran los tokens principales:

```css
.agenda-app {
  --agenda-bg: #101214;
  --agenda-panel: #191d21;
  --agenda-panel-alt: #20262c;
  --agenda-border: #303840;
  --agenda-muted: #a1aab5;
  --agenda-text: #edf1f5;
  --agenda-blue: #4a83df;
}
```

| Variable | Uso |
|---|---|
| `--agenda-bg` | Fondo general del calendario. |
| `--agenda-panel` | Superficies de paneles. |
| `--agenda-panel-alt` | Tarjetas y superficies secundarias. |
| `--agenda-border` | Bordes y separadores. |
| `--agenda-muted` | Texto auxiliar. |
| `--agenda-text` | Texto principal. |
| `--agenda-blue` | Acento azul principal. |

Algunos tonos de botones, estados y selección siguen definidos directamente en los selectores. Para mantener un tema coherente, cambia primero los tokens y después los colores específicos que se describen abajo.

### Colores de selección y día actual

En `CalendarPage.css`:

- `.agenda-day-selected`: fondo y contorno del día seleccionado.
- `.agenda-day-number-selected`: círculo azul del número seleccionado.
- `.agenda-day-today`: fondo sutil del día actual.
- `.agenda-day-number-today`: círculo dorado del día actual.
- `.agenda-day-lane-selected` y `.agenda-day-header-selected`: selección de las vistas semanal y diaria.

La selección viene desde `CalendarPage.tsx` mediante hooks de clase de FullCalendar 7. Si cambias esos nombres en TSX, actualiza también los selectores CSS correspondientes.

## 3. Layout del calendario

En `CalendarPage.css`:

| Selector | Qué modificar |
|---|---|
| `.agenda-topbar` | Alto de la barra superior (`min-height`) y espaciado. |
| `.agenda-body` | Columnas principales. Actualmente `228px minmax(0, 1fr) 274px`: barra izquierda, calendario flexible, panel derecho. |
| `.agenda-sidebar` | Espaciado y ancho visual de la zona izquierda; el ancho real se controla en `.agenda-body`. |
| `.agenda-calendar-area` | Padding de la zona central. |
| `.agenda-calendar-frame` | Altura mínima y borde del calendario. |
| `.agenda-availability-panel` | Padding y separación del panel derecho. |
| `.agenda-pending-tray` | Espaciado y fondo de la bandeja inferior. |

### Tamaño de celdas y vistas

- `.agenda-app .fc .fc-daygrid-day-frame`: altura mínima de celdas en vista mensual.
- `.agenda-app .fc .fc-timegrid-slot`: altura visual de cada bloque horario en semana/día.
- `.mini-calendar__day`: altura de cada número del mini calendario.

## 4. Avatares y colores de miembros

Los colores de las personas se guardan en `profiles.color`; no se deben asignar manualmente desde CSS para cada miembro.

Tamaños visuales:

- `.agenda-avatar--normal`: avatar mediano.
- `.agenda-avatar--small`: avatar compacto.
- `.calendar-event__avatar`: avatar dentro de un bloque de disponibilidad de FullCalendar.

Si quieres que los avatares destaquen más, modifica el `width`, `height`, `flex-basis` y `font-size` de esas clases. Ten presente que la altura de evento en el calendario puede limitar cuánto contenido cabe.

## 5. Formulario de disponibilidad

Los selectores principales son:

- `.agenda-availability-form`: separación general del formulario.
- `.agenda-availability-form label`: tamaño y color de etiquetas.
- `.agenda-availability-form input`: alto, fondo, borde y tipografía de campos.
- `.agenda-time-fields`: distribución de los campos Desde/Hasta.
- `.agenda-primary-button`: botón Guardar disponibilidad.
- `.agenda-inline-message--error` y `.agenda-inline-message--success`: mensajes de validación.

Para hacer los controles más grandes, cambia `height` de los inputs y `min-height` del botón. Si aumentas los tamaños, revisa el ancho del panel derecho para evitar desbordes.

## 6. Coincidencias de disponibilidad

Las coincidencias se presentan con:

- `.agenda-overlaps`: sección general.
- `.agenda-overlaps__count`: contador de intervalos comunes.
- `.agenda-overlaps__list`: separación vertical de resultados.
- `.agenda-overlap`: tarjeta de una franja coincidente.
- `.agenda-overlap__heading`: horario y cantidad de personas.
- `.agenda-overlap__member`: fila de cada miembro.

Los estilos de estas clases son globales (escritorio y móvil). No los coloques dentro de un `@media (max-width: 620px)` salvo que el ajuste sea intencionalmente exclusivo de móvil.

## 7. Bandeja de actividades pendientes

En `CalendarPage.css`:

- `.agenda-pending-heading`: título y contador.
- `.agenda-pending-empty`: estado vacío.
- `.agenda-pending-list`: fila horizontal desplazable.
- `.agenda-pending-card`: tarjeta individual. `width` y `min-width` definen su ancho.
- `.agenda-pending-card__cover`: portada/placeholder; ahora mismo el frontend aún no carga portadas desde Storage.
- `.agenda-pending-card__content`: textos de la propuesta.

La bandeja ya consulta eventos aprobados no programados, pero el formulario de propuesta y la subida de imágenes todavía están pendientes de desarrollo.

## 8. Panel administrativo

En `AdminPage.css`:

- `.admin-page`: ancho máximo general (`1120px`).
- `.admin-section`: tarjetas del panel.
- `.admin-create-form`: columnas del formulario.
- `.admin-member-row`: distribución de cada usuario.
- `.admin-status`: etiqueta de membresía.
- `.admin-password-status`: etiqueta del estado de contraseña.
- `.status-approved` / `.password-ready`: verde.
- `.status-pending` / `.password-pending`: amarillo.
- `.status-suspended` / `.status-rejected`: rojo.
- `.action-suspend`, `.action-reactivate`, `.action-reset`: colores de botones de acción.

El panel administrativo usa un tema claro, distinto del calendario oscuro.

## 9. Login y dashboard

En `App.css`:

- `.auth-card`, `.status-card`: ancho máximo, padding, borde y sombra.
- `.brand`: nombre y marca.
- `.primary-button`: botón azul principal.
- `.secondary-button`: botón secundario.
- `.input-wrapper`: caja de los campos de correo y contraseña.
- `.profile-avatar`: tamaño de avatar del dashboard.

## 10. Diseño responsive

`CalendarPage.css` usa estos breakpoints:

- `1180px`: reduce los anchos de columnas laterales.
- `900px`: el panel de disponibilidad baja debajo del calendario.
- `620px`: layout vertical móvil; los filtros de miembros se ocultan para ahorrar espacio.

`AdminPage.css` usa `680px` y `App.css` usa `480px`.

Después de modificar CSS, guarda y deja que Vite aplique HMR. Si el navegador conserva estilos antiguos, recarga con `Ctrl + F5`.

## 11. Recomendación para personalizar con seguridad

1. Cambiar un grupo de estilos por vez.
2. Guardar y revisar escritorio.
3. Revisar también un ancho móvil (por ejemplo, 390px).
4. Ejecutar `npm run build` para comprobar que no se afectó el proyecto.
5. No renombrar clases CSS sin cambiar la clase correspondiente en JSX/TSX.

Los comentarios del código señalan las secciones principales y los valores de personalización más habituales.
