import type { SearchParams } from './state'

/**
 * The timeline's two layouts while the owner picks one (2026-12-03: "it bothers me the timeline doesnt expand the
 * window width. feels kinda clunky to have the duration and play button flanking"). Both span the stage within its
 * padding with Play and the time together at the left: A in one row, Play and the time before the track; B the track
 * alone above Play and the time. `?timeline=a` or `?timeline=b` picks one for the page. This switch is temporary, on
 * branch agent/motion-work only, and goes once the owner has picked.
 */
export type TimelineLayout = 'a' | 'b'

export const TIMELINE_LAYOUT_PARAM = 'timeline'
export const DEFAULT_TIMELINE_LAYOUT: TimelineLayout = 'a'

const isTimelineLayout = (value: unknown): value is TimelineLayout => value === 'a' || value === 'b'

/** The layout the link names, if it names one. */
export function linkedTimelineLayout(query: SearchParams): TimelineLayout | undefined {
  const value = query[TIMELINE_LAYOUT_PARAM]
  const named = (Array.isArray(value) ? value[0] : value)?.toLowerCase()
  return isTimelineLayout(named) ? named : undefined
}

/** The tool's query with the layout the link named, so the address and Share keep it when the tool writes its query. */
export function withTimelineLayout(query: string, layout: TimelineLayout | undefined): string {
  if (!layout) return query
  return `${query}${query ? '&' : ''}${TIMELINE_LAYOUT_PARAM}=${layout}`
}
