# Personalizar el CSS de Emperium

La interfaz usa CSS propio y un tema compartido. Para cambiar la apariencia, empieza por las variables globales. Usa las hojas de cada pantalla para ajustar tamaños, distribución y estados de componentes concretos.

## Dónde editar

| Archivo | Qué puedes cambiar |
| --- | --- |
| [`src/index.css`](src/index.css) | Tema global, tipografía, estados de foco, avatares, barras de miembro y editor de recorte. |
| [`src/App.css`](src/App.css) | Inicio de sesión, cambio de contraseña, perfil y botones de esas pantallas. |
| [`src/pages/CalendarPage.css`](src/pages/CalendarPage.css) | Calendario, navegación, disponibilidad, bandeja, historial y modales de actividades. |
| [`src/pages/AdminPage.css`](src/pages/AdminPage.css) | Panel de administración, listado de miembros y etiquetas de estado. |
| [`public/emperium-logo.png`](public/emperium-logo.png) | Archivo del logotipo transparente, usado como marca y favicon. |

Los textos de la interfaz viven en TSX. Por ejemplo, para cambiar el ejemplo que aparece dentro del campo **Título**, busca `proposal-title` en [`ProposalModal.tsx`](src/components/ProposalModal.tsx) y edita su atributo `placeholder`.

## Cambiar el tema

Modifica los valores dentro de `:root` en [`src/index.css`](src/index.css).

| Variables | Controlan |
| --- | --- |
| `--agenda-bg`, `--agenda-panel`, `--agenda-panel-alt` | Fondo general, paneles y superficies secundarias. |
| `--agenda-text`, `--agenda-muted`, `--agenda-disabled` | Texto principal, auxiliar y atenuado. |
| `--agenda-border`, `--agenda-border-strong` | Separadores y bordes destacados. |
| `--agenda-blue`, `--agenda-accent-soft`, `--agenda-on-accent` | Color de acento, realce y texto sobre el acento. `--agenda-blue` usa lavanda actualmente. |
| `--agenda-selection`, `--agenda-hover` | Selección y fondo al pasar el cursor. |
| `--agenda-success`, `--agenda-warning`, `--agenda-danger` y sus pares `-bg` | Texto y superficies de los estados. |
| `--font-ui`, `--space-xs` a `--space-xl` | Tipografía base y escala común de espaciado. |
| `--radius-control`, `--radius-panel`, `--radius-card`, `--control-height` | Radios de controles, paneles y tarjetas, y altura de controles compartidos. |
| `--agenda-overlay`, `--agenda-modal-shadow` | Velo y sombra de los modales. |

Por ejemplo, puedes probar un acento más cálido reemplazando estas cuatro declaraciones del bloque existente:

```css
--agenda-blue: #e6ad58;
--agenda-accent-soft: #ffd99b;
--agenda-on-accent: #2c1c08;
--agenda-selection: #49351f;
```

Revisa juntos el fondo del botón, su texto, el foco de teclado y el día seleccionado al cambiar el acento. La fuente `Inter` se usa cuando está disponible en el dispositivo; la lista de `--font-ui` tiene alternativas del sistema.

## Calendario y diseño adaptable

Abre [`CalendarPage.css`](src/pages/CalendarPage.css) y busca **Distribución principal y altura del calendario** para encontrar las reglas de escritorio que prevalecen sobre las primeras definiciones del archivo.

| Selector | Ajuste |
| --- | --- |
| `.agenda-topbar` | Altura, espaciado y columnas de la barra superior. |
| `.agenda-body` | Anchos de las columnas. En escritorio usa `200px minmax(0, 1fr) 270px` para navegación, calendario flexible y disponibilidad. |
| `.agenda-calendar-frame` | Altura, fondo, borde y variables visuales del tema de FullCalendar. |
| `.agenda-day.is-today`, `.agenda-day.is-selected` | Fondo del día actual y contorno del seleccionado. |
| `.agenda-day-lane.is-selected`, `.agenda-day-header.is-selected` | Selección en las vistas semanal y diaria. |
| `.calendar-event--scheduled` | Presentación de una actividad programada dentro de la celda. |
| `.calendar-availability .member-avatar` | Avatar de disponibilidad en una celda. Actualmente mide 25 px en escritorio y 22 px hasta 670 px. |

FullCalendar usa su tema clásico con variables `--fc-classic-*` en `.agenda-calendar-frame`. Los nombres `agenda-day`, `agenda-day-lane` y `agenda-day-header` los asignan los hooks de [`CalendarPage.tsx`](src/pages/CalendarPage.tsx). La altura visual se ajusta en CSS. El rango visible del día y la duración de cada bloque usan `slotMinTime`, `slotMaxTime` y `slotDuration` en TSX.

### Qué revisar al cambiar anchos

- **Hasta 1180 px.** Se estrechan las columnas laterales.
- **Hasta 960 px.** La disponibilidad baja debajo del calendario.
- **Hasta 670 px.** Entra la navegación móvil y los paneles se muestran con `.is-open`. Hay ajustes adicionales a 620 px, sobre todo para modales y controles compactos.
- **Administración y acceso.** Administración usa 680 px y `App.css` tiene ajustes a 480 px.

Si editas una propiedad repetida, usa **Estilos** o **Computed** en el inspector para ver cuál está ganando a ese ancho antes de agregar otra regla.

## Cambios frecuentes por pantalla

| Quiero cambiar… | Busca esto |
| --- | --- |
| El tamaño de **Emperium** y del logo al iniciar sesión | `.auth-card > .brand` y `.auth-card > .brand .emperium-logo` en `App.css`. |
| El ancho o el relleno de la tarjeta de acceso | `.auth-card` en `App.css`. |
| La forma de los campos y su foco | `.input-wrapper` en `App.css`, y las reglas de `.agenda-modal__field` en `CalendarPage.css` para los modales. |
| El tamaño del avatar de perfil o del editor | `.avatar-settings .member-avatar`, `.avatar-crop` y `.avatar-crop__viewport` en `index.css`. |
| Los horarios del grupo y las coincidencias | `.agenda-my-slots`, `.agenda-overlaps` y `.agenda-availability-toggle > summary` en `CalendarPage.css`. El estado abierto inicial se define con `open` en los elementos `details` de `CalendarPage.tsx`. |
| El tamaño y el espaciado de las tarjetas pendientes | `.agenda-pending-list`, `.agenda-pending-card` y `.agenda-pending-card__cover-media` en `CalendarPage.css`. |
| La ventana para elegir una fecha directamente | `.agenda-quick-schedule` en `CalendarPage.css`. |
| El color de las fechas abiertas a votación | `.calendar-event.is-voting` en `CalendarPage.css`. |
| El historial de actividades y las notas | `.agenda-movie-history`, `.agenda-pending-card.is-watched`, `.agenda-activity-ratings` y `.agenda-rating-scale` en `CalendarPage.css`. |
| El ancho de una ventana de coordinación | `.agenda-modal` y `.agenda-modal--wide` en `CalendarPage.css`. |
| Las etiquetas y filas de Administración | `.admin-member-row`, `.admin-status` y `.admin-password-status` en `AdminPage.css`. |

El color individual se guarda en `profiles.color` y el componente lo transmite a CSS con `--member-color`. Para cambiar el tamaño, borde o separación visual de todos los avatares, edita `.member-avatar` o `.member-identity` en `index.css`. El color asignado a cada persona depende del perfil y de la paleta de la base.

### Ejemplo: avatares más grandes solo en el calendario

En `CalendarPage.css`, ajusta el ancho y el alto en la regla existente y en la variante de móvil.

```css
.calendar-availability .member-avatar {
  width: 28px;
  height: 28px;
}

@media (max-width: 670px) {
  .calendar-availability .member-avatar {
    width: 23px;
    height: 23px;
  }
}
```

## Ver y publicar un cambio

1. Ejecuta `npm run dev` y abre la URL local. El inspector sirve para probar valores temporalmente y buscar el archivo y el selector que los definen.
2. Guarda el ajuste en el archivo fuente. Revisa el calendario en escritorio y a **390 px**, incluidas celdas con varios avatares, los paneles plegables y los modales.
3. Ejecuta `npm run build`. Cuando subas el cambio a `main`, GitHub iniciará **Publicar Emperium en GitHub Pages**. La página se actualiza cuando el despliegue termina correctamente.
