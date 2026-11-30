// Whether the no-white styles leave the default pictures as they are: every pack's default mix in every mood at seeds
// 1, 2 and 4 (16:9), drawn from a frozen copy of staging and from this worktree in each style, compared pixel by
// pixel. Prints, per style, how many frames differ and the largest difference in 8-bit levels.
//   node prototypes/two-color-fix/defaults-check.mjs [--styles 0,1,3,4] [--base staging]
import fs from 'node:fs'
import { frozenCopy, renderFrames } from './lib/render.mjs'

const arg = (name, fallback = null) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}
const styles = arg('styles', '0,1,3,4').split(',').map(Number)
const base = arg('base', 'staging')
const frames = []
for (const pack of ['primary', 'bold', 'elemental', 'atmospheric'])
  for (const mood of ['sunset', 'contour', 'rush'])
    for (const seed of [1, 2, 4]) frames.push({ id: `${pack}-${mood}-s${seed}`, mood, pack, seed, format: '16x9', mix: null })

const copy = frozenCopy(base)
try {
  const before = await renderFrames(frames, { root: copy })
  for (const style of styles) {
    const after = await renderFrames(frames.map((f) => ({ ...f, style })))
    let differ = 0
    let most = 0
    for (const f of frames) {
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
    console.log(`style ${style}: ${differ} of ${frames.length} default frames differ from ${base}; largest difference ${most} levels`)
  }
} finally {
  fs.rmSync(copy, { recursive: true, force: true })
}
