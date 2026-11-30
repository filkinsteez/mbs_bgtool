import type { MoodId } from '@/light'
import { clampDrag, type LightDrag } from './controls'

/** A picture option under the Mood tiles: a seed the tool draws, and the line it is drawn with (none: the seed's own light). */
export interface MoodChoice {
  name: string
  seed: number
  drag?: LightDrag
}

/**
 * The three options under Contour's and Sunrise's Mood tiles, with Shuffle under them (owner, 2026-11-24: "we'll want
 * to add in 3 options for shapes, not sure what those would be right now, so lets add in 3 others and keep shuffle for
 * now"). Placeholders until the stakeholders give the final three. Contour's are named by their layout
 * (`MERGED_SHAPES`); Sunrise's are lit from the bottom, a corner and the side. Rush has none.
 */
export const MOOD_CHOICES: Partial<Record<MoodId, readonly MoodChoice[]>> = {
  contour: [
    { name: 'Bend', seed: 12 },
    { name: 'Horizon', seed: 8 },
    { name: 'Wash', seed: 27 },
  ],
  sunset: [
    { name: 'Rise', seed: 5 },
    { name: 'Corner', seed: 4, drag: { from: [0, 1], to: [1, 0] } },
    { name: 'Side', seed: 11, drag: { from: [1, 0.5], to: [0, 0.5] } },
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
