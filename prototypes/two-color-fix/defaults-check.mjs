// Whether this worktree draws the pictures it must leave alone exactly as a base commit does: every pack's default mix
// in every mood at seeds 1, 2 and 4 (16:9), and light mode in Primary and Atmospheric at their light default mix and
// at a two-color mix with no light color (when the base has light mode), compared pixel by pixel. Prints how many
// frames differ and the largest difference.
//   node prototypes/two-color-fix/defaults-check.mjs [--base agent/light-mode-ui] [--no-light]
import fs from 'node:fs'
import { frozenCopy, renderFrames } from './lib/render.mjs'

const arg = (name, fallback = null) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}
const base = arg('base', 'agent/light-mode-ui')
const frames = []
for (const mood of ['sunset', 'contour', 'rush'])
  for (const seed of [1, 2, 4]) {
    for (const pack of ['primary', 'bold', 'elemental', 'atmospheric']) frames.push({ id: `${pack}-${mood}-s${seed}`, set: 'default mixes', mood, pack, seed, format: '16x9', mix: null })
    if (process.argv.includes('--no-light')) continue
    for (const pack of ['primary', 'atmospheric']) frames.push({ id: `light-${pack}-${mood}-s${seed}`, set: 'light mode', mood, pack, seed, format: '16x9', mix: null, light: true })
    frames.push({ id: `light-two-primary-${mood}-s${seed}`, set: 'light mode, two colors', mood, pack: 'primary', seed, format: '16x9', mix: { 'Meta Blue': 0.5, 'Near-black': 0.5 }, light: true })
    frames.push({ id: `light-two-atmospheric-${mood}-s${seed}`, set: 'light mode, two colors', mood, pack: 'atmospheric', seed, format: '16x9', mix: { Slate: 0.5, 'Near-black': 0.5 }, light: true })
  }

const copy = frozenCopy(base)
try {
  const before = await renderFrames(frames, { root: copy })
  const after = await renderFrames(frames)
  for (const set of new Set(frames.map((f) => f.set))) {
    let differ = 0
    let most = 0
    const inSet = frames.filter((f) => f.set === set)
    for (const f of inSet) {
      const a = before.get(f.id)
      const b = after.get(f.id)
      if (a.error || b.error) {
        console.log(`${f.id}: ${a.error ?? b.error}`)
        continue
      }
      let frameMost = 0
      for (let i = 0; i < a.rgb.length; i++) frameMost = Math.max(frameMost, Math.abs(a.rgb[i] - b.rgb[i]))
      if (frameMost > 0) differ++
      most = Math.max(most, frameMost)
    }
    console.log(`${set}: ${differ} of ${inSet.length} frames differ from ${base}; largest difference ${most} levels`)
  }
} finally {
  fs.rmSync(copy, { recursive: true, force: true })
}
