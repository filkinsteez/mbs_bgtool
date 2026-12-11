import { hueOrder, type ColorPack, type PackColor, type PackId } from './packs'

/** How much of the picture each pack color gets: one share per pack color, in pack order, summing to 1. 0 is off. */
export interface ColorMix {
  readonly shares: readonly number[]
}

/** One pack color that is on, with its share of the picture. */
export interface MixColor {
  readonly color: PackColor
  readonly share: number
}

export const META_BLUE_HEX = '#0064E0'
/** The most one color can have, so at least two colors are always on. */
export const MAX_SHARE = 0.9
/**
 * The share a color's slider moves in, 5% in every pack, and every percentage the sliders set is a multiple of it, so
 * the numbers read as simple ones (stakeholders, 2026-11-23: "round out these numbers and lock them simple numbers like
 * maybe 5, 20, 50"; owner, 2026-11-24). It replaced the 25% and 20% segments of 2026-11-11.
 */
export const MIX_STEP = 0.05
/** Steps in the whole picture. */
const STEPS = Math.round(1 / MIX_STEP)
/**
 * Meta Blue's share in each pack's default mix, at least half the picture, with the pack's other colors sharing the
 * rest evenly in whole steps: 50, 25 and 25 in Primary, 55 and 15 each in Bold, 60 and 10 each in Elemental and
 * Atmospheric (owner, 2026-11-24).
 */
export const DEFAULT_META_BLUE_SHARES: Readonly<Record<PackId, number>> = { primary: 0.5, bold: 0.55, elemental: 0.6, atmospheric: 0.6 }
/** The fewest colors a mix has on. */
export const MIN_COLORS_ON = 2

const EPSILON = 1e-9
/** Shares closer than this to a step count as on it, so float error never skips or repeats a step. */
const ON_STEP = 1e-6

export function metaBlueIndex(pack: ColorPack): number {
  return pack.colors.findIndex((color) => color.hex.toUpperCase() === META_BLUE_HEX)
}

export function defaultMetaBlueShare(pack: ColorPack): number {
  return DEFAULT_META_BLUE_SHARES[pack.id]
}

export function defaultMix(pack: ColorPack): ColorMix {
  const count = pack.colors.length
  const blue = metaBlueIndex(pack)
  if (blue < 0) return { shares: pack.colors.map(() => 1 / count) }
  const share = defaultMetaBlueShare(pack)
  const rest = (1 - share) / (count - 1)
  return { shares: pack.colors.map((_, index) => (index === blue ? share : rest)) }
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0)

function normalized(shares: readonly number[]): number[] {
  const total = sum(shares)
  return shares.map((share) => share / total)
}

/** The other colors' shares with color `index` at 0; the default mix's when all of them are off. */
function othersOf(pack: ColorPack, mix: ColorMix, index: number): number[] {
  const others = mix.shares.map((share, i) => (i === index ? 0 : share))
  return sum(others) > EPSILON ? others : defaultMix(pack).shares.map((share, i) => (i === index ? 0 : share))
}

/** The lowest share color `index` can have with the others keeping their ratios and none above MAX_SHARE. */
function lowestShare(pack: ColorPack, mix: ColorMix, index: number): number {
  const others = othersOf(pack, mix, index)
  return Math.max(0, 1 - MAX_SHARE / (Math.max(...others) / sum(others)))
}

/**
 * Sets one color's share. The other colors keep their ratios to each other and fill the rest; if all of them were
 * off, they come back in the default mix's ratios. The value is held between 0 and MAX_SHARE, and above the share
 * that would push another color over MAX_SHARE (the last two colors on never go below 10% each).
 */
export function setShare(pack: ColorPack, mix: ColorMix, index: number, value: number): ColorMix {
  if (index < 0 || index >= pack.colors.length) throw new Error(`No color ${index} in ${pack.id}`)
  const others = othersOf(pack, mix, index)
  const othersTotal = sum(others)
  const share = Math.min(MAX_SHARE, Math.max(lowestShare(pack, mix, index), Number.isFinite(value) ? value : 0))
  const shares = others.map((other, i) => (i === index ? share : (other / othersTotal) * (1 - share)))
  return { shares: normalized(shares) }
}

/**
 * The mix on whole steps: every color that is on gets a whole number of steps, at least one, and together they make
 * the whole picture. The steps left after rounding down go to colors with the same share together: to the set of such
 * groups that takes exactly the steps left and has the largest remainders, so a slider move never splits two equal
 * colors into 10% and 5%. When no set of whole groups takes exactly that many, they go by largest remainder (of equal
 * remainders, first in hue order). Color `fixed`, set on a step already, keeps its share as far as the other colors
 * leave room for theirs.
 */
export function onSteps(pack: ColorPack, mix: ColorMix, fixed = -1): ColorMix {
  const exact = mix.shares.map((share) => share * STEPS)
  const order = hueOrder(pack)
  const rank = new Map(order.map((index, place) => [index, place]))
  const place = (index: number) => rank.get(index) ?? index
  const others = order.filter((i) => mix.shares[i] > EPSILON && i !== fixed)
  const steps = mix.shares.map(() => 0)
  if (fixed >= 0 && mix.shares[fixed] > EPSILON) steps[fixed] = Math.max(1, Math.min(Math.round(exact[fixed]), STEPS - others.length))
  for (const i of others) steps[i] = Math.max(1, Math.floor(exact[i] + ON_STEP))
  let left = STEPS - sum(steps)
  const byRest = [...others].sort((a, b) => exact[b] - steps[b] - (exact[a] - steps[a]) || place(a) - place(b))
  const equalShares: number[][] = []
  for (const i of byRest) {
    const group = equalShares.find((g) => Math.abs(exact[g[0]] - exact[i]) < ON_STEP)
    if (group) group.push(i)
    else equalShares.push([i])
  }
  let best: number[][] | null = null
  let bestRest = -1
  for (let set = 1; left > 0 && set < 1 << equalShares.length; set++) {
    const chosen = equalShares.filter((_, g) => set & (1 << g))
    if (chosen.reduce((count, group) => count + group.length, 0) !== left) continue
    const rest = chosen.reduce((total, group) => total + group.reduce((part, i) => part + exact[i] - steps[i], 0), 0)
    if (rest > bestRest + ON_STEP) {
      best = chosen
      bestRest = rest
    }
  }
  if (best) {
    for (const group of best) for (const i of group) steps[i]++
    left = 0
  }
  for (let k = 0; left > 0 && byRest.length > 0; k++, left--) steps[byRest[k % byRest.length]]++
  while (left < 0) {
    const most = others.filter((i) => steps[i] > 1).sort((a, b) => steps[b] - steps[a] || exact[a] - steps[a] - (exact[b] - steps[b]) || place(b) - place(a))[0]
    if (most === undefined) break
    steps[most]--
    left++
  }
  return { shares: steps.map((s) => s / STEPS) }
}

/**
 * The lowest and highest share color `index` can be set to on the steps: up to MAX_SHARE, less while more colors are
 * on, as each other color that is on keeps a step; and down to 0 (off) unless that would leave fewer than two colors on
 * or push another color over MAX_SHARE, then to the first step above.
 */
export function stepRange(pack: ColorPack, mix: ColorMix, index: number): readonly [number, number] {
  const othersOn = mix.shares.filter((share, i) => i !== index && share > EPSILON).length
  const highest = Math.min(MAX_SHARE, 1 - MIX_STEP * Math.max(1, othersOn))
  const lowest = Math.max(0, Math.ceil(lowestShare(pack, mix, index) / MIX_STEP - ON_STEP)) * MIX_STEP
  return [Math.min(lowest, highest), highest]
}

/**
 * Sets color `index` to the step nearest `value` within its range (stepRange). The others share the rest in their
 * ratios, rounded to whole steps (onSteps), so every percentage is a multiple of the step.
 */
export function setStep(pack: ColorPack, mix: ColorMix, index: number, value: number): ColorMix {
  const [lowest, highest] = stepRange(pack, mix, index)
  return onSteps(pack, setShare(pack, mix, index, Math.min(highest, Math.max(lowest, Math.round(value / MIX_STEP) * MIX_STEP))), index)
}

/**
 * The step a key moves color `index` to, or null for other keys: an arrow or Page key moves one step from the step at
 * or past its share, Home and End go to the ends of its range (stepRange).
 */
export function stepForKey(pack: ColorPack, mix: ColorMix, index: number, key: string): number | null {
  const step = MIX_STEP
  const share = mix.shares[index]
  const [lowest, highest] = stepRange(pack, mix, index)
  let next: number
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
    case 'PageUp':
      next = (Math.floor(share / step + ON_STEP) + 1) * step
      break
    case 'ArrowLeft':
    case 'ArrowDown':
    case 'PageDown':
      next = (Math.ceil(share / step - ON_STEP) - 1) * step
      break
    case 'Home':
      next = lowest
      break
    case 'End':
      next = highest
      break
    default:
      return null
  }
  return Math.min(highest, Math.max(lowest, next))
}

/**
 * The mix as a link carries it: its whole percents (formatMix), read back. The tool keeps every mix the user sets in
 * this form, so a link, a history entry and an export show exactly the picture that was on screen.
 */
export function linkMix(pack: ColorPack, mix: ColorMix): ColorMix {
  return parseMix(pack, formatMix(pack, mix))
}

/**
 * The mixes one slider move away from `mix`: each color at each other step of its range, as setStep sets it, nearest
 * steps first, each mix once (two moves can round to the same mix). A drag or keys on one color only reach these (the
 * color sliders set every step of a run on one color from the mix the run started at), so the preview can solve them
 * ahead of time.
 */
export function neighbourMixes(pack: ColorPack, mix: ColorMix): ColorMix[] {
  const found: { distance: number; mix: ColorMix }[] = []
  for (const index of hueOrder(pack)) {
    const [lowest, highest] = stepRange(pack, mix, index)
    for (let k = Math.round(lowest / MIX_STEP); k <= Math.round(highest / MIX_STEP); k++) {
      const distance = Math.abs(k * MIX_STEP - mix.shares[index])
      if (distance > ON_STEP) found.push({ distance, mix: linkMix(pack, setStep(pack, mix, index, k * MIX_STEP)) })
    }
  }
  const seen = new Set<string>()
  return found
    .sort((a, b) => a.distance - b.distance)
    .filter(({ mix: m }) => {
      const key = m.shares.map((share) => share.toFixed(9)).join(',')
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .map((entry) => entry.mix)
}

export function isColorOn(mix: ColorMix, index: number): boolean {
  return mix.shares[index] > EPSILON
}

export function colorsOn(mix: ColorMix): number {
  return mix.shares.filter((share) => share > EPSILON).length
}

/** A color's switch can turn it off while more than MIN_COLORS_ON colors are on. */
export function canTurnOff(mix: ColorMix, index: number): boolean {
  return isColorOn(mix, index) && colorsOn(mix) > MIN_COLORS_ON
}

/**
 * A color's switch: off is the color at 0%, the others keeping their ratios; on brings it back at `restore` (the share
 * it had, or the default mix's). The mix stays as it is when the switch already matches, or when turning the color off
 * would leave fewer than MIN_COLORS_ON on.
 */
export function setColorOn(pack: ColorPack, mix: ColorMix, index: number, on: boolean, restore = defaultMix(pack).shares[index]): ColorMix {
  if (on === isColorOn(mix, index) || (!on && !canTurnOff(mix, index))) return mix
  return setShare(pack, mix, index, on ? restore : 0)
}

export function isMetaBlueOn(pack: ColorPack, mix: ColorMix): boolean {
  const blue = metaBlueIndex(pack)
  return blue >= 0 && isColorOn(mix, blue)
}

/** The Meta Blue switch: off is Meta Blue at 0%; on brings it back at `restore` (the share it had, or the default's). */
export function setMetaBlue(pack: ColorPack, mix: ColorMix, on: boolean, restore = defaultMetaBlueShare(pack)): ColorMix {
  const blue = metaBlueIndex(pack)
  return blue < 0 ? mix : setColorOn(pack, mix, blue, on, restore)
}

/**
 * The mix a newly picked pack starts with: Meta Blue keeps its share, on the nearest step (0% if it was off), and the
 * new pack's other colors share the rest evenly in whole steps; from one pack's default mix the new pack's default.
 * Packs never mix, so no other color's share carries over.
 */
export function mixForPack(from: ColorPack, mix: ColorMix, to: ColorPack): ColorMix {
  const fromBlue = metaBlueIndex(from)
  const toBlue = metaBlueIndex(to)
  if (fromBlue < 0 || toBlue < 0) return defaultMix(to)
  const share = mix.shares[fromBlue]
  if (Math.abs(share - defaultMetaBlueShare(from)) < ON_STEP) return defaultMix(to)
  const onStep = Math.min(Math.round(share / MIX_STEP) * MIX_STEP, MAX_SHARE, 1 - MIX_STEP * (to.colors.length - 1))
  return onSteps(to, setShare(to, defaultMix(to), toBlue, onStep), toBlue)
}

/** The colors that are on, in pack order, with their shares (summing to 1). */
export function mixColors(pack: ColorPack, mix: ColorMix): MixColor[] {
  return pack.colors.map((color, index) => ({ color, share: mix.shares[index] })).filter((entry) => entry.share > EPSILON)
}

/**
 * Whole percents in pack order that sum to 100, by largest remainder, for labels and the URL; of equal remainders the
 * color first in hue order gets the extra percent, so the rows read the same way down whatever the pack order. A color
 * that is on gets at least 1% (taken from the biggest), so the rounding never turns a color off.
 */
export function mixPercents(pack: ColorPack, mix: ColorMix): number[] {
  const exact = mix.shares.map((share) => share * 100)
  const percents = mix.shares.map((share, index) => (share > EPSILON ? Math.max(1, Math.floor(exact[index])) : 0))
  const rank = new Map(hueOrder(pack).map((index, place) => [index, place]))
  const order = exact
    .map((value, index) => ({ index, rest: value - percents[index] }))
    .sort((a, b) => b.rest - a.rest || (rank.get(a.index) ?? a.index) - (rank.get(b.index) ?? b.index))
  const missing = 100 - sum(percents)
  for (let k = 0; k < missing; k++) percents[order[k % order.length].index]++
  for (let k = 0; k < -missing; k++) percents[percents.indexOf(Math.max(...percents))]--
  return percents
}

/** A mix from shares in pack order, or null when they don't make a valid mix for the pack. */
export function mixFromShares(pack: ColorPack, shares: readonly number[]): ColorMix | null {
  if (shares.length !== pack.colors.length) return null
  if (shares.some((share) => !Number.isFinite(share) || share < 0)) return null
  const total = sum(shares)
  if (total <= 0) return null
  const result = normalized(shares)
  if (result.filter((share) => share > EPSILON).length < MIN_COLORS_ON) return null
  if (result.some((share) => share > MAX_SHARE + 0.005)) return null
  return { shares: result }
}

/** A pack color's key in a link's mix=: its name in lower case with hyphens for spaces ("meta-blue", "orange-red"). */
export function mixKey(color: PackColor): string {
  return color.name.toLowerCase().replace(/\s+/g, '-')
}

/** Alternative Saffron color slugs accepted by `parseMix` alongside the canonical pack slugs. */
const MIX_KEY_ALIASES: Readonly<Record<string, string>> = {
  teal: 'cyan',
  orange: 'orange-red',
  sand: 'tan',
  mist: 'ice',
  'meta-gray': 'near-black',
}

/**
 * Reads `mix=`: each color that is on as its key and whole percent ("meta-blue:25,cyan:75"), in any order; colors it
 * doesn't name are off. Accepts Saffron aliases ("teal", "mist", "sand", "meta-gray", "orange") for backward and
 * forward compatibility. Missing, unreadable, or not a valid mix for the pack gives the pack's default mix.
 */
export function parseMix(pack: ColorPack, param: string | null | undefined): ColorMix {
  if (!param) return defaultMix(pack)
  const shares = pack.colors.map(() => 0)
  const named = new Set<number>()
  for (const part of param.split(',')) {
    const match = /^([a-z-]+):(\d{1,3})$/.exec(part.trim())
    const slug = match ? (MIX_KEY_ALIASES[match[1]] ?? match[1]) : ''
    const index = match ? pack.colors.findIndex((color) => mixKey(color) === slug) : -1
    if (!match || index < 0 || named.has(index)) return defaultMix(pack)
    named.add(index)
    shares[index] = Number(match[2])
  }
  return mixFromShares(pack, shares) ?? defaultMix(pack)
}

/**
 * The `mix=` value: each color that is on, in hue order, as its key and whole percent ("meta-blue:25,cyan:75"), so a
 * link keeps its colors whatever the pack order. Null for the pack's default mix, so default links carry no mix=.
 */
export function formatMix(pack: ColorPack, mix: ColorMix): string | null {
  const percents = mixPercents(pack, mix)
  const defaults = mixPercents(pack, defaultMix(pack))
  if (percents.every((percent, i) => percent === defaults[i])) return null
  return hueOrder(pack)
    .filter((index) => percents[index] > 0)
    .map((index) => `${mixKey(pack.colors[index])}:${percents[index]}`)
    .join(',')
}
