import { hexToLinear, isHex, normalizeHex, srgbToLinear } from '@/light/color/srgb'
import { clampDrag, type LightDrag } from '@/tool/controls'
import { MOOD_CHOICES } from '@/tool/moodChoices'
import { isLight, type ToolState } from '@/tool/state'
import { applyPatch, LinkRequestError, listWords, type SettingsPatch } from './links'
import type { NormalizedRect } from './renderTypes'

export const NAMED_REGIONS = {
  'left-third': { x: 0, y: 0, width: 1 / 3, height: 1 },
  'right-third': { x: 2 / 3, y: 0, width: 1 / 3, height: 1 },
  'top-third': { x: 0, y: 0, width: 1, height: 1 / 3 },
  'bottom-third': { x: 0, y: 2 / 3, width: 1, height: 1 / 3 },
  center: { x: 0.2, y: 0.25, width: 0.6, height: 0.5 },
  'top-left': { x: 0, y: 0, width: 0.5, height: 0.5 },
  'top-right': { x: 0.5, y: 0, width: 0.5, height: 0.5 },
  'bottom-left': { x: 0, y: 0.5, width: 0.5, height: 0.5 },
  'bottom-right': { x: 0.5, y: 0.5, width: 0.5, height: 0.5 },
  'left-half': { x: 0, y: 0, width: 0.5, height: 1 },
  'right-half': { x: 0.5, y: 0, width: 0.5, height: 1 },
  'top-half': { x: 0, y: 0, width: 1, height: 0.5 },
  'bottom-half': { x: 0, y: 0.5, width: 1, height: 0.5 },
} as const satisfies Record<string, NormalizedRect>

export type NamedRegion = keyof typeof NAMED_REGIONS

export const NAMED_REGION_LIST = Object.keys(NAMED_REGIONS) as NamedRegion[]

export type RegionInput = string | NormalizedRect

export interface ArtDirectionInput {
  readonly region: RegionInput
  readonly textColor?: string
  readonly headline?: string
  readonly minContrast?: number
}

export interface ResolvedArtDirection {
  readonly regionLabel: string
  readonly region: NormalizedRect
  readonly textColor: string
  readonly headline?: string
  readonly minContrast: number
}

export interface ContrastReport {
  readonly regionLabel: string
  readonly region: NormalizedRect
  readonly textColor: string
  readonly minContrast: number
  readonly p05Contrast: number
  readonly p10Contrast: number
  readonly medianContrast: number
  readonly meanLuminance: number
  readonly passesAALarge: boolean
  readonly passesAANormal: boolean
  readonly passesAAA: boolean
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
const round2 = (value: number) => Math.round(value * 100) / 100

/** Relative luminance of linear RGB per WCAG 2.x. */
export function relativeLuminanceLinear(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG 2.x contrast ratio between two relative luminances (1 to 21). */
export function contrastRatio(l1: number, l2: number): number {
  const hi = Math.max(l1, l2)
  const lo = Math.min(l1, l2)
  return (hi + 0.05) / (lo + 0.05)
}

/** Resolves a named region or custom normalized rectangle. */
export function resolveRegion(input: RegionInput): { label: string; rect: NormalizedRect } {
  if (typeof input === 'string') {
    const key = input.trim().toLowerCase().replace(/[\s_]+/g, '-')
    if (key in NAMED_REGIONS) {
      return { label: key, rect: NAMED_REGIONS[key as NamedRegion] }
    }
    throw new LinkRequestError(`Unknown region "${input}". Valid named regions are ${listWords(NAMED_REGION_LIST)}, or pass { x, y, width, height } in 0..1.`)
  }
  const { x, y, width, height } = input
  if (![x, y, width, height].every(Number.isFinite)) {
    throw new LinkRequestError('Region rectangle x, y, width, and height must be finite numbers in 0..1.')
  }
  if (x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > 1.0001 || y + height > 1.0001) {
    throw new LinkRequestError('Region rectangle must fit within 0..1 on both axes with positive width and height.')
  }
  const rect: NormalizedRect = {
    x: round2(x),
    y: round2(y),
    width: round2(Math.min(width, 1 - x)),
    height: round2(Math.min(height, 1 - y)),
  }
  return { label: `custom(${rect.x},${rect.y},${rect.width}x${rect.height})`, rect }
}

/** Resolves text color ("white", "black", or hex) to uppercase #RRGGBB. */
export function resolveTextColor(raw?: string): string {
  const value = (raw ?? 'white').trim()
  const key = value.toLowerCase()
  if (key === 'white') return '#FFFFFF'
  if (key === 'black') return '#000000'
  if (isHex(value)) return normalizeHex(value)
  throw new LinkRequestError(`Invalid textColor "${value}". Use "white", "black", or a hex color such as "#FFFFFF" or "#1C2B33".`)
}

export function resolveArtDirection(input: ArtDirectionInput): ResolvedArtDirection {
  const { label, rect } = resolveRegion(input.region)
  const textColor = resolveTextColor(input.textColor)
  const minContrast = input.minContrast ?? 4.5
  if (!Number.isFinite(minContrast) || minContrast < 1 || minContrast > 21) {
    throw new LinkRequestError('artDirection.minContrast must be a WCAG contrast ratio between 1 and 21 (e.g., 3.0 for AA large or 4.5 for AA normal).')
  }
  const headline = input.headline?.trim()
  return {
    regionLabel: label,
    region: rect,
    textColor,
    ...(headline ? { headline } : {}),
    minContrast,
  }
}

/**
 * Measures WCAG 2.x contrast across all pixels in `region` of a top-down RGBA8 image, plus the image's overall
 * luminance span so ranking can prefer readable candidates that still have visible light elsewhere in the frame.
 */
export function measureRegionContrast(
  rgba: Uint8Array,
  width: number,
  height: number,
  art: Pick<ResolvedArtDirection, 'regionLabel' | 'region' | 'textColor'>,
): { report: ContrastReport; frameLuminanceSpan: number } {
  const [tr, tg, tb] = hexToLinear(art.textColor)
  const textLum = relativeLuminanceLinear(tr, tg, tb)

  const x0 = Math.max(0, Math.min(width - 1, Math.floor(art.region.x * width)))
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(art.region.y * height)))
  const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil((art.region.x + art.region.width) * width)))
  const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil((art.region.y + art.region.height) * height)))

  // Precompute 256-entry sRGB -> linear table for speed.
  const lut = new Float64Array(256)
  for (let i = 0; i < 256; i++) lut[i] = srgbToLinear(i / 255)

  const ratios: number[] = []
  let lumSum = 0
  for (let py = y0; py < y1; py++) {
    const rowOffset = py * width * 4
    for (let px = x0; px < x1; px++) {
      const idx = rowOffset + px * 4
      const lum = relativeLuminanceLinear(lut[rgba[idx]], lut[rgba[idx + 1]], lut[rgba[idx + 2]])
      lumSum += lum
      ratios.push(contrastRatio(textLum, lum))
    }
  }
  ratios.sort((a, b) => a - b)

  // Sample whole-frame luminance span (p95 - p05) on a stride to detect overly flat/empty candidates.
  const frameLums: number[] = []
  const stride = Math.max(1, Math.floor(Math.sqrt((width * height) / 4096)))
  for (let py = 0; py < height; py += stride) {
    const rowOffset = py * width * 4
    for (let px = 0; px < width; px += stride) {
      const idx = rowOffset + px * 4
      frameLums.push(relativeLuminanceLinear(lut[rgba[idx]], lut[rgba[idx + 1]], lut[rgba[idx + 2]]))
    }
  }
  frameLums.sort((a, b) => a - b)
  const p05Lum = frameLums[Math.floor(frameLums.length * 0.05)] ?? 0
  const p95Lum = frameLums[Math.min(frameLums.length - 1, Math.floor(frameLums.length * 0.95))] ?? 0

  const minC = ratios[0] ?? 1
  const p05C = ratios[Math.floor(ratios.length * 0.05)] ?? minC
  const p10C = ratios[Math.floor(ratios.length * 0.1)] ?? minC
  const medianC = ratios[Math.floor(ratios.length * 0.5)] ?? minC
  const meanLum = ratios.length > 0 ? lumSum / ratios.length : 0

  return {
    report: {
      regionLabel: art.regionLabel,
      region: art.region,
      textColor: art.textColor,
      minContrast: round2(minC),
      p05Contrast: round2(p05C),
      p10Contrast: round2(p10C),
      medianContrast: round2(medianC),
      meanLuminance: round2(meanLum),
      passesAALarge: p10C >= 3.0,
      passesAANormal: p10C >= 4.5,
      passesAAA: p10C >= 7.0,
    },
    frameLuminanceSpan: p95Lum - p05Lum,
  }
}

function makeDrag(from: [number, number], to: [number, number]): LightDrag | null {
  return clampDrag({ from: [clamp01(from[0]), clamp01(from[1])], to: [clamp01(to[0]), clamp01(to[1])] }) ?? null
}

/**
 * Generates candidate placement/seed patches for a base state and art-direction target so a subsequent probe pass can
 * measure actual pixel contrast and select the strongest distinct options.
 */
export function buildArtDirectionCandidates(base: ToolState, art: ResolvedArtDirection, desiredCount: number): SettingsPatch[] {
  const [tr, tg, tb] = hexToLinear(art.textColor)
  const lightText = relativeLuminanceLinear(tr, tg, tb) >= 0.35
  const lightGround = isLight(base)
  // In dark mode, light text needs the bright light AWAY from the region; in light mode, the ground is bright, so
  // dark text wants the bright pale ground in the region (strong color away), and light text wants darker hues nearby.
  const pushLightAway = lightGround ? !lightText : lightText

  const rx = art.region.x + art.region.width / 2
  const ry = art.region.y + art.region.height / 2
  // Mirror center across 0.5, biased toward the far side when the region sits near center.
  const dx = Math.abs(rx - 0.5) < 0.12 ? 0.38 : 0.5 - rx
  const dy = Math.abs(ry - 0.5) < 0.12 ? 0.32 : 0.5 - ry
  const ox = clamp01(0.5 + Math.sign(dx || 1) * Math.max(0.32, Math.min(0.45, Math.abs(dx) * 1.25)))
  const oy = clamp01(0.5 + Math.sign(dy || 1) * Math.max(0.24, Math.min(0.44, Math.abs(dy) * 1.15)))

  const oriented = (far: [number, number], near: [number, number]): LightDrag | null =>
    pushLightAway ? makeDrag(far, near) : makeDrag(near, far)

  const patches: SettingsPatch[] = []
  const poolSize = Math.max(7, desiredCount * 3)

  if (base.mood === 'contour') {
    // Contour's shapes place the lit logo curve in different parts of the frame; sample both MOOD_CHOICES and varied
    // seeds with directional lines pushing the hot spot away from (or toward) the target region.
    const choices = MOOD_CHOICES.contour ?? []
    const contourSeeds = [...new Set([base.seed, ...choices.map((c) => c.seed), 1, 3, 4, 6, 7, 14, 15, 19, 22, 24, 33])]
    const contourPoolSize = Math.max(12, desiredCount * 4)
    const linePool: (LightDrag | null)[] = [
      oriented([ox, oy], [rx, ry]),
      oriented([ox, clamp01(1 - oy)], [rx, clamp01(1 - ry)]),
      oriented([ox, 0.5], [rx, 0.5]),
      oriented([ox, 0.85], [rx, 0.18]),
      oriented([ox, 0.18], [rx, 0.85]),
      null,
    ]
    for (let i = 0; i < contourSeeds.length && patches.length < contourPoolSize; i++) {
      const seed = contourSeeds[i]
      const line = linePool[i % linePool.length]
      patches.push(line ? { seed, line } : { seed, line: null })
    }
    return patches
  }

  if (base.mood === 'sunset') {
    const drags = [
      oriented([ox, oy], [rx, ry]),
      oriented([ox, clamp01(oy + 0.3)], [rx, clamp01(ry - 0.25)]),
      oriented([ox, clamp01(oy - 0.3)], [rx, clamp01(ry + 0.25)]),
      oriented([clamp01(ox + (ox > 0.5 ? 0.08 : -0.08)), 0.88], [rx, 0.15]),
      oriented([clamp01(ox + (ox > 0.5 ? 0.08 : -0.08)), 0.14], [rx, 0.88]),
      oriented([ox, 0.5], [rx, 0.5]),
      oriented([0.5, oy > 0.5 ? 0.92 : 0.08], [rx, ry]),
    ].filter((d): d is LightDrag => d !== null)
    for (const line of drags.slice(0, poolSize)) patches.push({ line })
    return patches
  }

  // Rush: streaks start at `from` and run toward `to`.
  const rushDrags = [
    oriented([ox, oy], [rx, ry]),
    oriented([ox, 0.84], [rx, 0.22]),
    oriented([ox, 0.18], [rx, 0.82]),
    oriented([ox, 0.5], [rx, 0.5]),
    oriented([clamp01(ox - (ox - 0.5) * 0.25), 0.88], [rx, 0.12]),
    oriented([clamp01(ox - (ox - 0.5) * 0.25), 0.12], [rx, 0.88]),
    oriented([ox, 0.68], [clamp01(rx + 0.1), 0.28]),
  ].filter((d): d is LightDrag => d !== null)
  for (let i = 0; i < rushDrags.length && patches.length < poolSize; i++) {
    const seed = i < 4 ? base.seed : ((base.seed + i * 11) % 100) + 1
    patches.push({ seed, line: rushDrags[i] })
  }
  return patches
}

export interface ScoredCandidate {
  readonly patch: SettingsPatch
  readonly state: ToolState
  readonly query: string
  readonly contrast: ContrastReport
  readonly frameLuminanceSpan: number
  readonly score: number
}

/**
 * Scores a candidate probe result: prioritizes meeting `art.minContrast` cleanly across the region (`p05Contrast` and
 * `minContrast` catch thin bright Contour rims cutting across the text zone while `p10Contrast` stays grain-tolerant),
 * and prefers candidates that keep visible light elsewhere in the frame.
 */
export function scoreCandidate(contrast: ContrastReport, frameLuminanceSpan: number, minContrast: number): number {
  const meetsP10 = contrast.p10Contrast >= minContrast ? 100 : 0
  const meetsP05 = contrast.p05Contrast >= minContrast ? 40 : 0
  const meetsLarge = contrast.passesAALarge ? 30 : 0
  const contrastScore =
    Math.min(12, contrast.minContrast) * 3 +
    Math.min(12, contrast.p05Contrast) * 3 +
    Math.min(12, contrast.p10Contrast) * 2 +
    Math.min(15, contrast.medianContrast) * 1.0
  // Penalize nearly blank frames where light was pushed completely out of view.
  const richnessBonus = Math.min(1, frameLuminanceSpan / 0.12) * 12
  return meetsP10 + meetsP05 + meetsLarge + contrastScore + richnessBonus
}

/** Resolves candidate patches safely against a base state, dropping any duplicate canonical queries. */
export function resolveCandidateStates(base: ToolState, patches: readonly SettingsPatch[]): { patch: SettingsPatch; state: ToolState; query: string }[] {
  const seen = new Set<string>()
  const out: { patch: SettingsPatch; state: ToolState; query: string }[] = []
  for (const patch of patches) {
    const applied = applyPatch(base, patch)
    if (seen.has(applied.query)) continue
    seen.add(applied.query)
    out.push({ patch, state: applied.state, query: applied.query })
  }
  return out
}
