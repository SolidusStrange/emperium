/*
 * Icono Lucide asociado a cada categoría de actividad.
 * Definido como componente estático fuera del render para cumplir con React Compiler / oxlint.
 */

import {
  BookOpen,
  CalendarDays,
  Film,
  Gamepad2,
  MapPin,
  Sparkles,
  Tv,
  Utensils,
} from 'lucide-react'

import type { EventCategory } from '../types/calendar'

interface CategoryIconProps {
  category: EventCategory | 'manga'
  size?: number
}

export default function CategoryIcon({ category, size = 16 }: CategoryIconProps) {
  switch (category) {
    case 'movie':
      return <Film size={size} />
    case 'series':
      return <Tv size={size} />
    case 'anime':
      return <Sparkles size={size} />
    case 'manga':
      return <BookOpen size={size} />
    case 'game':
      return <Gamepad2 size={size} />
    case 'meal':
      return <Utensils size={size} />
    case 'outing':
      return <MapPin size={size} />
    default:
      return <CalendarDays size={size} />
  }
}
