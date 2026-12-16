import type { EventCategory } from '../types/calendar'
import { EVENT_CATEGORY_OPTIONS } from './eventHelpers'

export type RecommendationCategory = EventCategory | 'manga'

export const RECOMMENDATION_CATEGORY_OPTIONS = EVENT_CATEGORY_OPTIONS.flatMap<{
  value: RecommendationCategory
  label: string
}>((option) => option.value === 'anime' ? [option, { value: 'manga', label: 'Manga' }] : [option])
