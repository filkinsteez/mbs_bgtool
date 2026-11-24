// Checks that a light-mode patch leaves today's look alone: every mood in Primary and Atmospheric, seeds 1 and 2, at
// 16:9 and 9:16 with the default mix, drawn from a copy of 22fd6f9e and from a copy with the patch applied (its new
// settings off), compared pixel by pixel.
//   node prototypes/light-mode/check-today.mjs [--patch <file>]
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../..')
const BASE = '22fd6f9e'
const COPY_PATHS = ['src', 'scripts', 'public', 'package.json', 'tsconfig.json']
const LONG = 480

const flag = process.argv.indexOf('--patch')
const patch = path.resolve(flag >= 0 ? process.argv[flag + 1] : path.join(HERE, 'patches/light-mode.patch'))

function copyOf(withPatch) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), withPatch ? 'light-mode-patched-' : 'light-mode-base-'))
  execFileSync('sh', ['-c', 'r="$1"; v="$2"; d="$3"; shift 3; git -C "$r" archive "$v" "$@" | tar -x -C "$d"', 'sh', ROOT, BASE, dir, ...COPY_PATHS])
  if (withPatch) execFileSync('git', ['apply', '--whitespace=nowarn', patch], { cwd: dir })
  fs.symlinkSync(fs.realpathSync(path.join(ROOT, 'node_modules')), path.join(dir, 'node_modules'))
  return dir
}

const frames = []
for (const pack of ['primary', 'atmospheric'])
  for (const mood of ['sunset', 'contour', 'rush']) for (const seed of [1, 2]) for (const format of ['16x9', '9x16']) frames.push({ pack, mood, seed, format })

async function draw(tree) {
  const { startHarness } = await import(pathToFileURL(path.join(tree, 'scripts/light/lib/harness.mjs')).href)
  const harness = await startHarness()
  const out = []
  try {
    const tool = await harness.ssr('/src/tool/controls.ts')
    const filters = await harness.ssr('/src/tool/filterControl.ts')
    const state = await harness.ssr('/src/tool/state.ts')
    const { getPack } = await harness.ssr('/src/light/color/packs.ts')
    const stage = await harness.ssr('/src/light/color/stage.ts')
    const mixes = await harness.ssr('/src/light/color/mix.ts')
    const design = getPack(stage.COLOR_DESIGN_PACK)
    for (const f of frames) {
      const aspect = f.format === '9x16' ? 9 / 16 : 16 / 9
      const pack = getPack(f.pack)
      const look = state.MOOD_LOOKS[f.mood]
      const controls = tool.toolControls(look, design, f.seed, aspect, undefined)
      const scene = filters.withFilter(stage.withColorMix(tool.buildScene(look, design, f.seed, controls, aspect), pack, mixes.defaultMix(pack)), { filter: 'none', strength: 0.5 })
      const [width, height] = aspect > 1 ? [LONG, Math.round(LONG / aspect)] : [Math.round(LONG * aspect), LONG]
      out.push((await harness.render({ scene, width, height, supersample: 2 })).data)
    }
  } finally {
    await harness.close()
  }
  return out
}

const base = copyOf(false)
const patched = copyOf(true)
try {
  const [a, b] = [await draw(base), await draw(patched)]
  let same = 0
  frames.forEach((f, i) => {
    let most = 0
    let differing = 0
    for (let p = 0; p < a[i].length; p++) {
      const d = Math.abs(a[i][p] - b[i][p])
      if (d > 0) differing++
      most = Math.max(most, d)
    }
    if (differing === 0) same++
    console.log(`${f.mood} ${f.pack} s${f.seed} ${f.format}: ${differing === 0 ? 'same pixels' : `${differing} channel values differ, by up to ${most}`}`)
  })
  console.log(`${same} of ${frames.length} frames have the same pixels with the patch's settings off`)
  if (same !== frames.length) process.exitCode = 1
} finally {
  fs.rmSync(base, { recursive: true, force: true })
  fs.rmSync(patched, { recursive: true, force: true })
}
