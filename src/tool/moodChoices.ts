import type { MoodId } from '@/light'
import { clampDrag, type LightDrag } from './controls'
import { allowsMoodDrag, seedForMood } from './state'

/** A picture option under the Mood tiles: a seed the tool draws, and the line it is drawn with (none: the seed's own light). */
export interface MoodChoice {
  name: string
  seed: number
  drag?: LightDrag
}

/**
 * The picture options under Contour's and Sunrise's Mood tiles:
 * - Contour (3 Shape options + Shuffle): Bend, Horizon, Wash.
 * - Sunrise (4 locked Position options, no Shuffle, owner 2026-12-11): Arch, Cross, Outer, Inner.
 * Rush has only Shuffle.
 */
export const MOOD_CHOICES: Partial<Record<MoodId, readonly MoodChoice[]>> = {
  contour: [
    { name: 'Bend', seed: 12 },
    { name: 'Horizon', seed: 8 },
    { name: 'Wash', seed: 27 },
  ],
  sunset: [
    { name: 'Arch', seed: 1 },
    { name: 'Cross', seed: 2 },
    { name: 'Outer', seed: 3 },
    { name: 'Inner', seed: 4 },
  ],
}

/** The title over each mood's options. */
export const CHOICE_TITLES: Partial<Record<MoodId, string>> = { contour: 'Shape', sunset: 'Position' }

/**
 * The options' key in the panel, set on their tiles as `data-dial-path` (TilePicker). No DialKit control has it, so
 * their slot sits right after the Mood tiles' (ToolPanel), and no link parameter has it either.
 */
export const CHOICE_PATH = 'choice'

/** Whether two lines are the same once each is kept as a link keeps it (`clampDrag`); two missing lines are the same. */
function sameLine(a: LightDrag | undefined, b: LightDrag | undefined): boolean {
  const [p, q] = [a && clampDrag(a), b && clampDrag(b)]
  if (!p || !q) return !p && !q
  return p.from[0] === q.from[0] && p.from[1] === q.from[1] && p.to[0] === q.to[0] && p.to[1] === q.to[1]
}

/**
 * The option the picture shows: the mood's option with this seed and line, or null when none has them (after Shuffle
 * or a drag on Contour). Sunrise maps any seed onto its 4 locked crops and ignores drag lines, so one tile is always
 * highlighted.
 */
export function shownChoice(mood: MoodId, seed: number, drag: LightDrag | undefined): MoodChoice | null {
  const effectiveSeed = seedForMood(mood, seed)
  const effectiveDrag = allowsMoodDrag(mood) ? drag : undefined
  return MOOD_CHOICES[mood]?.find((choice) => choice.seed === effectiveSeed && sameLine(choice.drag, effectiveDrag)) ?? null
}
