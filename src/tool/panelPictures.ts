import type { MoodId } from '@/light'
import { MOOD_LOOKS } from './state'

/**
 * The pictures on the panel's Mood buttons and on the options under them: fixed renders made by
 * `scripts/light/panel-pictures.mjs`, not live, and the same whichever pack is picked. A mood's picture shows its one
 * look; an option's shows its seed and line (`MOOD_CHOICES`).
 */
const FOLDER = '/panel'

export const moodPicture = (mood: MoodId) => `${FOLDER}/${MOOD_LOOKS[mood].replace('.', '-')}.webp`

/** The picture of the mood's option at `index` (0 for the first), by place, so changing an option keeps its file name. */
export const choicePicture = (mood: MoodId, index: number) => `${FOLDER}/${mood}-choice-${index + 1}.webp`
