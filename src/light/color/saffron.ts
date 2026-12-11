import { linearToOklab } from './oklab'
import { HUE_ORDER, hueOrder, type ColorPack, type PackId } from './packs'
import { hexToLinear } from './srgb'

/**
 * Pairs of pack colors (by color name) whose direct gradient transition Saffron marks disallowed
 * (Figma section 489:16423, 2026-12-10 owner decision):
 * - Primary: all pairs allowed
 * - Bold: no Meta Blue -> Yellow, no Cyan (Teal) -> Orange-red
 * - Elemental: no Meta Blue -> Forest, no Meta Blue -> Tan (Sand), no Lime -> Tan (Sand), no Tan (Sand) -> Plum
 * - Atmospheric: no Meta Blue -> Slate
 */
export const SAFFRON_DISALLOWED: Readonly<Record<PackId, readonly (readonly [string, string])[]>> = {
  primary: [],
  bold: [
    ['Meta Blue', 'Yellow'],
    ['Cyan', 'Orange-red'],
  ],
  elemental: [
    ['Meta Blue', 'Forest'],
    ['Meta Blue', 'Tan'],
    ['Lime', 'Tan'],
    ['Tan', 'Plum'],
  ],
  atmospheric: [['Meta Blue', 'Slate']],
}

const disallowedSets: Readonly<Record<PackId, ReadonlySet<string>>> = {
  primary: new Set(),
  bold: new Set(SAFFRON_DISALLOWED.bold.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`])),
  elemental: new Set(SAFFRON_DISALLOWED.elemental.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`])),
  atmospheric: new Set(SAFFRON_DISALLOWED.atmospheric.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`])),
}

/** Whether two colors in `packId` may sit directly next to each other in a gradient under Saffron's rules. */
export function isSaffronAllowed(packId: PackId, nameA: string, nameB: string): boolean {
  if (nameA === nameB) return true
  return !disallowedSets[packId].has(`${nameA}|${nameB}`)
}

function disallowedCount(pack: ColorPack, seq: readonly number[]): number {
  let bad = 0
  for (let i = 1; i < seq.length; i++) {
    if (!isSaffronAllowed(pack.id, pack.colors[seq[i - 1]].name, pack.colors[seq[i]].name)) bad++
  }
  return bad
}

function inversions(seq: readonly number[], rank: ReadonlyMap<number, number>): number {
  let count = 0
  for (let i = 0; i < seq.length; i++) {
    for (let j = i + 1; j < seq.length; j++) {
      if ((rank.get(seq[i]) ?? i) > (rank.get(seq[j]) ?? j)) count++
    }
  }
  return count
}

function permutations(items: readonly number[]): number[][] {
  if (items.length <= 1) return [[...items]]
  const result: number[][] = []
  for (let i = 0; i < items.length; i++) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)]
    for (const tail of permutations(rest)) result.push([items[i], ...tail])
  }
  return result
}

/**
 * Orders active pack color indices (into `pack.colors`) to honor Saffron's allowed/disallowed transitions:
 * - Starts from `HUE_ORDER[pack.id]` filtered to `activeIndices`; if that sequence has zero disallowed adjacent pairs,
 *   keeps it unchanged.
 * - Otherwise picks the permutation with the fewest disallowed adjacent pairs, breaking ties by fewest inversions
 *   relative to `HUE_ORDER[pack.id]` (smallest local swap, e.g. Bold without Cyan -> Meta Blue, Orange-red, Yellow),
 *   then earliest position of the filtered default first color.
 */
export function saffronOrder(pack: ColorPack, activeIndices: readonly number[]): number[] {
  const active = new Set(activeIndices)
  const base = hueOrder(pack).filter((index) => active.has(index))
  if (base.length <= 2 || disallowedCount(pack, base) === 0) return base
  const rank = new Map(base.map((index, pos) => [index, pos]))
  const first = base[0]
  let best = base
  let bestBad = disallowedCount(pack, base)
  let bestInv = 0
  let bestFirst = 0
  for (const perm of permutations(base)) {
    const bad = disallowedCount(pack, perm)
    if (bad > bestBad) continue
    const inv = inversions(perm, rank)
    const firstAt = perm.indexOf(first)
    if (bad < bestBad || inv < bestInv || (inv === bestInv && firstAt < bestFirst)) {
      best = perm
      bestBad = bad
      bestInv = inv
      bestFirst = firstAt
    }
  }
  return best
}

/** Whether the pack's full `HUE_ORDER` starts with its brighter half (Primary, Elemental, Atmospheric) or darker half (Bold). */
export function packHueStartsBright(pack: ColorPack): boolean {
  const ordered = HUE_ORDER[pack.id].map((name) => {
    const color = pack.colors.find((c) => c.name === name)!
    return linearToOklab(hexToLinear(color.hex))[0]
  })
  const half = Math.max(1, Math.floor(ordered.length / 2))
  const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  return mean(ordered.slice(0, half)) >= mean(ordered.slice(ordered.length - half))
}

/**
 * Ordered active color indices for Sunrise's blurred 10:1 Meta symbol gradient (`S = 0` outer canvas to `S = 1` symbol
 * core).
 * - In Light mode (`lightMode = true`, Primary & Atmospheric): the light ground (White or Mist) sits at `S = 0`, and
 *   the active colors run from the brighter / Meta-Blue end toward the darkest end at `S = 1`.
 * - In Dark mode (`lightMode = false`): the darker end of the pack sits at `S = 0` (outer ground) and the brighter /
 *   accent end glows inside the symbol at `S = 1`.
 * Every adjacent pair satisfies Saffron's allowed-pair rules whenever a valid path exists.
 */
export function sunriseOrder(pack: ColorPack, activeIndices: readonly number[], lightMode: boolean): number[] {
  const ordered = saffronOrder(pack, activeIndices)
  const startsBright = packHueStartsBright(pack)
  if (lightMode) {
    // Atmospheric Light (Ice is the ground at S = 0): place Steel beside Ice and Meta Blue before Near-black/Slate
    // so lightness steps monotonically from airy Mist -> Steel -> Meta Blue -> Cobalt/Royal/Deep Navy, keeping every
    // adjacent pair strictly Saffron-allowed (never putting Meta Blue next to Slate).
    if (pack.id === 'atmospheric' && ordered.length >= 2) {
      const idxOf = (name: string) => pack.colors.findIndex((c) => c.name === name)
      const active = new Set(ordered)
      const preferred = ['Steel', 'Meta Blue', 'Near-black', 'Slate', 'Ice']
        .map(idxOf)
        .filter((i) => i >= 0 && active.has(i))
      if (preferred.length === ordered.length && disallowedCount(pack, preferred) === 0) return preferred
    }
    // Brighter / Meta-Blue end touches the Light ground at S = 0, deepening into darker colors at S = 1.
    return startsBright ? ordered : [...ordered].reverse()
  }
  // Dark mode: darker end anchors S = 0 (outer background), brighter/accent end glows inside S = 1.
  const dark = startsBright ? [...ordered].reverse() : ordered
  // In Atmospheric Dark mode, connect Near-black directly into Meta Blue -> Steel -> Ice (with Slate on the dark side
  // of Near-black) whenever Saffron allows it: eliminates the pale Steel lightness reversal before Meta Blue and lets
  // Near-black -> Meta Blue carry the full deep-navy -> royal -> cobalt -> Meta Blue -> Steel -> Ice progression.
  if (pack.id === 'atmospheric' && dark.length >= 3) {
    const idxOf = (name: string) => pack.colors.findIndex((c) => c.name === name)
    const active = new Set(dark)
    const preferred = ['Slate', 'Near-black', 'Meta Blue', 'Steel', 'Ice']
      .map(idxOf)
      .filter((i) => i >= 0 && active.has(i))
    if (preferred.length === dark.length && disallowedCount(pack, preferred) === 0) return preferred
    const iceIdx = idxOf('Ice')
    const blueIdx = idxOf('Meta Blue')
    const posIce = dark.indexOf(iceIdx)
    const posBlue = dark.indexOf(blueIdx)
    if (posIce === dark.length - 2 && posBlue === dark.length - 1) {
      const prev = dark[posIce - 1]
      if (isSaffronAllowed(pack.id, pack.colors[prev].name, pack.colors[blueIdx].name)) {
        const next = [...dark]
        next[posIce] = blueIdx
        next[posBlue] = iceIdx
        return next
      }
    }
  }
  return dark
}
