// Whether pairs of saved frames match: for each pair, how many pixels differ and the largest difference in levels.
//   node prototypes/two-color-fix/tools/same-frames.mjs a.png b.png [c.png d.png ...]
import { loadPng } from '../lib/render.mjs'

const files = process.argv.slice(2)
for (let k = 0; k + 1 < files.length; k += 2) {
  const [a, b] = [await loadPng(files[k]), await loadPng(files[k + 1])]
  if (a.width !== b.width || a.height !== b.height) {
    console.log(`${files[k]} vs ${files[k + 1]}: sizes differ`)
    continue
  }
  let differ = 0
  let most = 0
  for (let i = 0; i < a.rgb.length; i += 3) {
    const d = Math.max(Math.abs(a.rgb[i] - b.rgb[i]), Math.abs(a.rgb[i + 1] - b.rgb[i + 1]), Math.abs(a.rgb[i + 2] - b.rgb[i + 2]))
    if (d > 0) differ++
    most = Math.max(most, d)
  }
  console.log(`${files[k].split('/').pop()} vs ${files[k + 1].split('/').pop()}: ${differ} of ${a.rgb.length / 3} pixels differ, largest ${most} levels`)
}
