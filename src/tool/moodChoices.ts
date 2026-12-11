import type { MoodId } from '@/light'
import { clampDrag, type LightDrag } from './controls'

/** A picture option under the Mood tiles: a seed the tool draws, and the line it is drawn with (none: the seed's own light). */
export interface MoodChoice {
  name: string
  seed: number
  drag?: LightDrag
}

/**
 * The picture options under Contour's and Sunrise's Mood tiles, with Shuffle under them:
 * - Contour (3 Shape options): Bend, Horizon, Wash.
 * - Sunrise (4 Position options from Figma Slides 4 & 5, 2026-12-10): Top Arch, Crossover, Outer Curve, Inner Sweep.
 * Rush has only Shuffle.
 */
export const MOOD_CHOICES: Partial<Record<MoodId, readonly MoodChoice[]>> = {
  contour: [
    { name: 'Bend', seed: 12 },
    { name: 'Horizon', seed: 8 },
    { name: 'Wash', seed: 27 },
  ],
  sunset: [
    { name: 'Top Arch', seed: 1 },
    { name: 'Crossover', seed: 2 },
    { name: 'Outer Curve', seed: 3 },
    { name: 'Inner Sweep', seed: 4 },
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

/** The option the picture shows: the mood's option with this seed and line, or null when none has them (after Shuffle or a drag). */
export function shownChoice(mood: MoodId, seed: number, drag: LightDrag | undefined): MoodChoice | null {
  return MOOD_CHOICES[mood]?.find((choice) => choice.seed === seed && sameLine(choice.drag, drag)) ?? null
}
