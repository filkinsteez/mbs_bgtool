import { getPack, getRecipe, type RecipeId } from '@/light'
import { COLOR_DESIGN_PACK } from '@/light/color/stage'
import { washesBothSides } from '@/light/recipes/contour/mergedCompose'
import { mergedLayout } from '@/light/recipes/sunset/merged'
import { buildScene, clampDrag, FIXED_CONTROLS, lightPlace, MIN_DRAG_LENGTH, POINT_REACH, type LightDrag, type LightPoint } from './controls'

/** Whether the tool shows motion: the timeline under the image, the path it draws and Export video. Off since 2026-12-14. */
export const SHOW_MOTION = false

/**
 * The timeline and Export video (owner, 2026-11-25 and 2026-11-30): the light's line grows along the path, the dragged
 * line, from 5% of it to all of it in 4 s, eased in and out, and then holds the full line for 1 s, as the clips of
 * scripts/light/motion.mjs do.
 */
export const MOTION_SECONDS = 4
export const MOTION_HOLD_SECONDS = 1
export const MOTION_FPS = 30
/** The line's length when the growth starts, as a share of the full line. */
export const MOTION_START = 0.05
/** The video's frames: the growth, then the hold. Frame k shows the picture at k / MOTION_FPS seconds. */
export const MOTION_FRAMES = (MOTION_SECONDS + MOTION_HOLD_SECONDS) * MOTION_FPS

/** Frame count for any clip duration in seconds at MOTION_FPS. */
export function motionFrames(durationSeconds: number): number {
  return Math.max(1, Math.round(durationSeconds * MOTION_FPS))
}

/** A CSS cubic-bezier(x1, y1, x2, y2) timing function: the curve's y where its x is t. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  return (t) => {
    if (t <= 0) return 0
    if (t >= 1) return 1
    let low = 0
    let high = 1
    for (let i = 0; i < 40; i++) {
      const s = (low + high) / 2
      if (at(x1, x2, s) < t) low = s
      else high = s
    }
    return at(y1, y2, (low + high) / 2)
  }
}

/** Figma's "Ease in and out", cubic-bezier(0.42, 0, 0.58, 1). */
export const easeInOut = cubicBezier(0.42, 0, 0.58, 1)

/** How far the growth has gone `seconds` after it started, eased: 0 at the start, 1 from `revealSeconds` on. */
export function easedProgress(seconds: number, revealSeconds: number = MOTION_SECONDS): number {
  if (revealSeconds <= 0) return seconds >= 0 ? 1 : 0
  return easeInOut(seconds / revealSeconds)
}

/**
 * The line at `share` of its length: the same start and direction. The end isn't rounded to the tool's 0.001 steps,
 * since that rounding turned a short line a little from frame to frame (prototypes/motion/README.md).
 */
export function lineAt(line: LightDrag, share: number): LightDrag {
  if (share >= 1) return line
  return {
    from: line.from,
    to: [line.from[0] + share * (line.to[0] - line.from[0]), line.from[1] + share * (line.to[1] - line.from[1])],
  }
}

/** The share the growth starts at: MOTION_START, or more on a line so short that 5% of it would count as no line. */
export function startShare(line: LightDrag): number {
  const length = Math.hypot(line.to[0] - line.from[0], line.to[1] - line.from[1])
  return Math.min(1, Math.max(MOTION_START, (2 * MIN_DRAG_LENGTH) / Math.max(length, 1e-9)))
}

// ---------------------------------------------------------------------------------------------------- default lines

/** The frame's width and height in short sides. */
const frameShorts = (aspect: number): [number, number] => (aspect >= 1 ? [aspect, 1] : [1, 1 / aspect])

/** A place given in short sides from the frame's middle (y down), in frame units. */
function toFrame(place: readonly number[], aspect: number): LightPoint {
  const [fw, fh] = frameShorts(aspect)
  return [place[0] / fw + 0.5, place[1] / fh + 0.5]
}

/** How far (short sides) a line from `from` (frame units) can run along `way` (a unit vector in short sides) within `low`..`high` on each axis. */
function roomAlong(from: LightPoint, way: readonly number[], aspect: number, low: number, high: number): number {
  const [fw, fh] = frameShorts(aspect)
  let room = Infinity
  for (const [i, size] of [fw, fh].entries()) {
    const step = way[i] / size
    if (step > 1e-9) room = Math.min(room, (high - from[i]) / step)
    if (step < -1e-9) room = Math.min(room, (low - from[i]) / step)
  }
  return Math.max(0, room)
}

/** How far past the frame's edge a default line ends (short sides), as the clip script's lines did. */
const PAST_EDGE = 0.15
/** The shortest default line (short sides), so the light always has room to grow. */
const SHORTEST_LINE = 0.5
/** How far Contour's default line runs out from its edge (short sides). A longer one lit a tall frame's far sky in a second color. */
const RISE_LENGTH = 0.6
/** The longest default line along a wash's edge (short sides). */
const LONGEST_EDGE_LINE = 1.5

/** The line from `from` along `way` for `length` short sides, within the drag's reach and on the tool's 0.001 steps. */
function lineAlong(from: LightPoint, way: readonly number[], length: number, aspect: number): LightDrag | undefined {
  const [fw, fh] = frameShorts(aspect)
  const kept = Math.min(length, roomAlong(from, way, aspect, -POINT_REACH, 1 + POINT_REACH))
  return clampDrag({ from, to: [from[0] + (way[0] * kept) / fw, from[1] + (way[1] * kept) / fh] })
}

const CORNERS = [
  [-0.5, -0.5],
  [0.5, -0.5],
  [-0.5, 0.5],
  [0.5, 0.5],
] as const

/** Sunrise: from the seed's own light up its own sky, ending past the frame's farthest corner along it. */
function sunriseLine(seed: number, aspect: number): LightDrag | undefined {
  const { sun, up } = mergedLayout(seed, aspect)
  const [fw, fh] = frameShorts(aspect)
  const far = Math.max(...CORNERS.map(([x, y]) => (x * fw - sun[0]) * up[0] + (y * fh - sun[1]) * up[1]))
  return lineAlong(toFrame(sun, aspect), up, Math.max(SHORTEST_LINE, far + PAST_EDGE), aspect)
}

/**
 * Contour: from the seed's own light straight out from its edge, at right angles to it, to the side its glow is on and
 * away from the dark side (`faceDir` in the params), so the light rises from the edge instead of sliding along it
 * (owner, 2026-12-06: "i feel like the tangent line should be more like this so it feels like its rising than parallel
 * across the surface if that makes sense?"). A wash lights both sides of its edge, and a line out from it lit one side
 * and darkened the other, so a wash keeps its line along the edge.
 */
function contourLine(look: RecipeId, seed: number, aspect: number): LightDrag | undefined {
  if (look === 'contour.merged' && washesBothSides(seed)) return edgeLine(look, seed, aspect)
  const scene = buildScene(look, getPack(COLOR_DESIGN_PACK), seed, { ...FIXED_CONTROLS.contour }, aspect)
  const home = lightPlace(scene, aspect)
  const face = scene.params.faceDir
  if (!home || !Array.isArray(face) || face.length < 2 || !face.every(Number.isFinite)) return undefined
  const size = Math.hypot(face[0], face[1])
  if (size < 1e-6) return undefined
  return lineAlong(home, [face[0] / size, face[1] / size], RISE_LENGTH, aspect)
}

/**
 * A wash's line: from the seed's own light along its edge, toward the side with more of the frame ahead, up to past the
 * frame's edge. The way along the edge comes from where Light position moves the light on either side of the seed's
 * place; a place at an end of that range moves only one way, so wider steps are tried until the light moves.
 */
function edgeLine(look: RecipeId, seed: number, aspect: number): LightDrag | undefined {
  const design = getPack(COLOR_DESIGN_PACK)
  const placeAt = (mood: number) => lightPlace(buildScene(look, design, seed, { ...FIXED_CONTROLS.contour, mood }, aspect), aspect)
  const home = placeAt(FIXED_CONTROLS.contour.mood)
  if (!home) return undefined
  const [fw, fh] = frameShorts(aspect)
  let way: [number, number] | null = null
  for (const step of [0.05, 0.1, 0.2, 0.3, 0.5]) {
    const before = placeAt(FIXED_CONTROLS.contour.mood - step)
    const after = placeAt(FIXED_CONTROLS.contour.mood + step)
    if (!before || !after) return undefined
    const d = [(after[0] - before[0]) * fw, (after[1] - before[1]) * fh]
    const length = Math.hypot(d[0], d[1])
    if (length > 1e-3) {
      way = [d[0] / length, d[1] / length]
      break
    }
  }
  if (!way) return undefined
  const ahead = roomAlong(home, way, aspect, 0, 1)
  const behind = roomAlong(home, [-way[0], -way[1]], aspect, 0, 1)
  const chosen = ahead >= behind ? way : [-way[0], -way[1]]
  const length = Math.min(LONGEST_EDGE_LINE, Math.max(SHORTEST_LINE, Math.max(ahead, behind) + PAST_EDGE))
  return lineAlong(home, chosen, length, aspect)
}

/** Rush: the seed's own run, from where its streaks start along their way for their reach (`run` in the params). */
function rushLine(look: RecipeId, seed: number, aspect: number): LightDrag | undefined {
  const run = buildScene(look, getPack(COLOR_DESIGN_PACK), seed, { ...FIXED_CONTROLS.rush }, aspect).params.run
  if (!Array.isArray(run) || run.length < 4 || !run.every(Number.isFinite)) return undefined
  const [x, y, angle, reach] = run
  return lineAlong(toFrame([x, y], aspect), [Math.cos(angle), Math.sin(angle)], Math.max(SHORTEST_LINE, reach), aspect)
}

/** A line straight up the frame from just below its bottom edge, the clip script's first line, when a look's own can't be read. */
const RISE: LightDrag = { from: [0.5, 1.02], to: [0.5, -0.15] }

/**
 * The path the timeline and Export video use when the user hasn't dragged a line: from the seed's own light along the
 * seed's own way (Contour's straight out from its edge, a wash's along it), so the full line looks much like the picture
 * without a line.
 */
export function defaultLine(look: RecipeId, seed: number, aspect: number): LightDrag {
  const mood = getRecipe(look).mood
  switch (mood) {
    case 'sunset':
      return sunriseLine(seed, aspect) ?? RISE
    case 'contour':
      return contourLine(look, seed, aspect) ?? RISE
    case 'rush':
      return rushLine(look, seed, aspect) ?? RISE
    default: {
      const unknown: never = mood
      throw new Error(`Unknown mood: ${String(unknown)}`)
    }
  }
}

/** The path the light follows: the line drawn on the background, or the look's default line. */
export function motionLine(look: RecipeId, seed: number, aspect: number, drag: LightDrag | undefined): LightDrag {
  return drag ?? defaultLine(look, seed, aspect)
}
