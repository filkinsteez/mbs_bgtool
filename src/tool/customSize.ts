import type { FrameSize } from '@/light'

/**
 * The Format list's Custom size (stakeholders, 2026-11-23: "Maybe we add a custom size for those odd layouts?"; owner,
 * 2026-11-24): each side in whole pixels from SIDE_MIN up to SIDE_MAX, 4K's long side.
 */
export const SIDE_MIN = 64
export const SIDE_MAX = 3840
/**
 * The long side is at most this many times the short side, wide or tall: the widest frame every mood still draws well
 * (scripts/light/custom-sizes.mjs). At 5 to 1 Contour's rim gets a blot of light and a patch of red with a hard edge,
 * and Sunrise's colors meet through brown beside a straight dark edge; from 6 to 1 tall Sunrise gets stepped bands and
 * tall Rush gets blotches.
 */
export const RATIO_MAX = 4

/** A size as the link writes it: `1200x628`, width by height. */
export const sizeName = ({ width, height }: FrameSize): string => `${width}x${height}`

/** A size as the panel and the history show it: `1200 × 628`. */
export const sizeLabel = ({ width, height }: FrameSize): string => `${width} × ${height}`

/** The size a link or the panel names (`1200x628`), as it is; undefined for anything else. */
export function parseSize(value: unknown): FrameSize | undefined {
  const match = typeof value === 'string' ? /^(\d+)x(\d+)$/.exec(value) : null
  return match ? { width: Number(match[1]), height: Number(match[2]) } : undefined
}

/** The lowest and highest a side can be next to `other`: SIDE_MIN to SIDE_MAX, and within RATIO_MAX of `other`. */
export function sideRange(other: number): [number, number] {
  return [Math.max(SIDE_MIN, Math.ceil(other / RATIO_MAX)), Math.min(SIDE_MAX, Math.floor(other * RATIO_MAX))]
}

/** The nearest whole number of pixels that a side can be next to `other`. */
export function clampSide(value: number, other: number): number {
  const [low, high] = sideRange(other)
  return Math.min(high, Math.max(low, Math.round(value)))
}

/**
 * The nearest size within the limits: each side in whole pixels from SIDE_MIN to SIDE_MAX, and a size longer than
 * RATIO_MAX to 1 gets a longer short side.
 */
export function clampSize({ width, height }: FrameSize): FrameSize {
  const side = (value: number) => Math.min(SIDE_MAX, Math.max(SIDE_MIN, Math.round(value)))
  const [w, h] = [side(width), side(height)]
  if (w > h * RATIO_MAX) return { width: w, height: Math.ceil(w / RATIO_MAX) }
  if (h > w * RATIO_MAX) return { width: Math.ceil(h / RATIO_MAX), height: h }
  return { width: w, height: h }
}

/**
 * The side a Width or Height field sets from its text, next to the other side: the nearest whole number of pixels it
 * can be (`clampSide`), or `current` for an empty field or text that isn't a number. Spaces, commas and a closing
 * "px" are left out ("1,200 px" is 1200).
 */
export function readSide(text: string, current: number, other: number): number {
  const typed = text.replace(/[\s,]/g, '').replace(/px$/i, '')
  const value = Number(typed)
  return typed === '' || !Number.isFinite(value) ? current : clampSide(value, other)
}
