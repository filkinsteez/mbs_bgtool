// Draws frames as the tool draws them (color stage on, no filter), from this worktree or from a frozen copy of a
// commit; a frame with `light` is drawn in light mode (the light mix, the ground on), as slider-sweep.mjs --light does.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import sharp from 'sharp'

export const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const WORKTREE = path.resolve(HERE, '../..')
export const OUT = path.join(HERE, 'out')
const COPY_PATHS = ['src', 'scripts', 'public', 'package.json', 'tsconfig.json']
const ASPECT = { '16x9': 16 / 9, '9x16': 9 / 16 }

/** A frozen copy of `rev` (git archive) with node_modules linked, outside the worktree. */
export function frozenCopy(rev) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `two-color-fix-${rev.replace(/[^\w.-]/g, '-')}-`))
  execFileSync('sh', ['-c', 'r="$1"; v="$2"; d="$3"; shift 3; git -C "$r" archive "$v" "$@" | tar -x -C "$d"', 'sh', WORKTREE, rev, dir, ...COPY_PATHS])
  fs.symlinkSync(fs.realpathSync(path.join(WORKTREE, 'node_modules')), path.join(dir, 'node_modules'))
  return dir
}

/**
 * Renders `frames` from the repo at `root`. A frame: { id, mood: 'sunset' | 'contour' | 'rush', pack, seed, format,
 * mix: { 'Meta Blue': 0.5, ... } (unnamed colors 0) or null for the default mix, light (light mode), drag }.
 * Returns a Map from id to { rgb, width, height } or { error }.
 */
export async function renderFrames(frames, { root = WORKTREE, long = 480, supersample = 2, log = false } = {}) {
  const { startHarness } = await import(pathToFileURL(path.join(root, 'scripts/light/lib/harness.mjs')).href)
  const harness = await startHarness()
  const out = new Map()
  try {
    const tool = await harness.ssr('/src/tool/controls.ts')
    const filters = await harness.ssr('/src/tool/filterControl.ts')
    const state = await harness.ssr('/src/tool/state.ts')
    const { getPack } = await harness.ssr('/src/light/color/packs.ts')
    const stage = await harness.ssr('/src/light/color/stage.ts')
    const mixes = await harness.ssr('/src/light/color/mix.ts')
    const design = getPack(stage.COLOR_DESIGN_PACK)
    let done = 0
    for (const f of frames) {
      try {
        const aspect = ASPECT[f.format ?? '16x9']
        const pack = getPack(f.pack)
        let mix = mixes.defaultMix(pack)
        if (f.mix) {
          const named = Object.keys(f.mix).filter((name) => !pack.colors.some((c) => c.name === name))
          if (named.length) throw new Error(`no ${named.join(', ')} in ${f.pack}`)
          mix = mixes.mixFromShares(pack, pack.colors.map((c) => f.mix[c.name] ?? 0))
          if (!mix) throw new Error(`not a valid mix: ${JSON.stringify(f.mix)}`)
        }
        if (f.light) mix = (await harness.ssr('/src/light/color/lightMode.ts')).lightMix(pack, mix)
        const look = state.MOOD_LOOKS[f.mood]
        const drag = f.drag ? tool.clampDrag(f.drag) : undefined
        const controls = tool.toolControls(look, design, f.seed, aspect, drag)
        const built = stage.withColorMix(tool.buildScene(look, design, f.seed, controls, aspect), pack, mix, f.light ? 1 : 0)
        const scene = filters.withFilter(built, { filter: 'none', strength: 0.5 })
        const [width, height] = aspect >= 1 ? [long, Math.round(long / aspect)] : [Math.round(long * aspect), long]
        const image = await harness.render({ scene, width, height, supersample })
        const rgb = await sharp(image.data, { raw: { width, height, channels: 4 } }).removeAlpha().raw().toBuffer()
        out.set(f.id, { rgb, width, height })
      } catch (error) {
        out.set(f.id, { error: String(error.message ?? error).split('\n')[0] })
      }
      done++
      if (log && done % 10 === 0) console.log(`  ${done}/${frames.length}`)
    }
  } finally {
    await harness.close()
  }
  return out
}

export async function savePng(r, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  await sharp(r.rgb, { raw: { width: r.width, height: r.height, channels: 3 } }).png().toFile(file)
}

export async function loadPng(file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  return { rgb: data, width: info.width, height: info.height }
}
