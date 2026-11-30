// The change per slider step as a pack's light color goes from its default share to 0% in 5% steps (each step set from
// the default mix as the sliders set it: linkMix(setStep(default, color, step))), in each no-white style: the mean
// Oklab difference between neighbouring steps, at 320 px.
//   node prototypes/two-color-fix/steps.mjs [--styles 0,3] [--moods sunset,rush] [--seeds 1]
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { LIN, oklab } from '../../scripts/light/lib/banding.mjs'
import { WORKTREE } from './lib/render.mjs'

const arg = (name, fallback = null) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}
const styles = arg('styles', '0,3').split(',').map(Number)
const moods = arg('moods', 'sunset,rush').split(',')
const seeds = arg('seeds', '1').split(',').map(Number)
const RUNS = [
  { pack: 'primary', color: 'White' },
  { pack: 'bold', color: 'Yellow' },
  { pack: 'elemental', color: 'Lime' },
  { pack: 'atmospheric', color: 'Ice' },
]
const [W, H] = [320, 180]

const { startHarness } = await import(pathToFileURL(path.join(WORKTREE, 'scripts/light/lib/harness.mjs')).href)
const harness = await startHarness()
try {
  const tool = await harness.ssr('/src/tool/controls.ts')
  const filters = await harness.ssr('/src/tool/filterControl.ts')
  const state = await harness.ssr('/src/tool/state.ts')
  const { getPack } = await harness.ssr('/src/light/color/packs.ts')
  const stage = await harness.ssr('/src/light/color/stage.ts')
  const mixes = await harness.ssr('/src/light/color/mix.ts')
  const design = getPack(stage.COLOR_DESIGN_PACK)
  const lab = (rgb) => {
    const out = new Float32Array((rgb.length / 3) * 3)
    for (let i = 0; i < rgb.length / 3; i++) out.set(oklab([LIN[rgb[3 * i]], LIN[rgb[3 * i + 1]], LIN[rgb[3 * i + 2]]]), 3 * i)
    return out
  }
  const render = async (look, seed, pack, mix, style) => {
    const controls = tool.toolControls(look, design, seed, 16 / 9, undefined)
    const built = stage.withColorMix(tool.buildScene(look, design, seed, controls, 16 / 9), pack, mix)
    if (style) built.colorMix = { ...built.colorMix, noWhite: style }
    const image = await harness.render({ scene: filters.withFilter(built, { filter: 'none', strength: 0.5 }), width: W, height: H, supersample: 2 })
    return lab(await sharp(image.data, { raw: { width: W, height: H, channels: 4 } }).removeAlpha().raw().toBuffer())
  }
  for (const { pack: id, color } of RUNS) {
    const pack = getPack(id)
    const index = pack.colors.findIndex((c) => c.name === color)
    const start = mixes.defaultMix(pack)
    const steps = []
    for (let s = Math.round(start.shares[index] / 0.05); s >= 0; s--) steps.push(s * 0.05)
    for (const mood of moods)
      for (const seed of seeds)
        for (const style of styles) {
          const look = state.MOOD_LOOKS[mood]
          let last = null
          const deltas = []
          for (const share of steps) {
            const mix = mixes.linkMix(pack, mixes.setStep(pack, start, index, share))
            const now = await render(look, seed, pack, mix, style)
            if (last) {
              let d = 0
              for (let i = 0; i < now.length; i += 3) d += Math.hypot(now[i] - last[i], now[i + 1] - last[i + 1], now[i + 2] - last[i + 2])
              deltas.push(d / (now.length / 3))
            }
            last = now
          }
          const label = steps.slice(1).map((s, k) => `${Math.round(steps[k] * 100)}->${Math.round(s * 100)}: ${deltas[k].toFixed(4)}`).join('  ')
          console.log(`${id} ${color} ${mood} s${seed} style ${style}: ${label}`)
        }
  }
} finally {
  await harness.close()
}
