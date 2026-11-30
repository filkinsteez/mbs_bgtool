// The owner's before/after pictures of the final version: each two-color case drawn from a frozen copy of the base
// (today) and from this worktree, side by side with plain captions, one file per case named final-<case>.jpg. The
// frames are kept in out/final/frames.
//   node prototypes/two-color-fix/final.mjs --out <dir> [--base staging] [--long 960]
import fs from 'node:fs'
import path from 'node:path'
import { frozenCopy, OUT, renderFrames, savePng } from './lib/render.mjs'
import { sheet } from './lib/sheet.mjs'

const arg = (name, fallback = null) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}
const out = arg('out')
if (!out) throw new Error('usage: node prototypes/two-color-fix/final.mjs --out <dir> [--base staging] [--long 960]')
const base = arg('base', 'staging')
const long = Number(arg('long', 960))

const BLUE_DARK = { 'Meta Blue': 0.5, 'Near-black': 0.5 }
const CASES = [
  { key: 'blue-and-dark-blue-sunrise', pack: 'primary', mix: BLUE_DARK, mood: 'sunset', title: 'Primary: Meta Blue and Near-black at 50% each, White off. Sunrise, seed 1' },
  { key: 'blue-and-dark-blue-contour', pack: 'primary', mix: BLUE_DARK, mood: 'contour', title: 'Primary: Meta Blue and Near-black at 50% each, White off. Contour, seed 1' },
  { key: 'blue-and-dark-blue-rush', pack: 'primary', mix: BLUE_DARK, mood: 'rush', title: 'Primary: Meta Blue and Near-black at 50% each, White off. Rush, seed 1' },
  { key: 'blue-and-plum-sunrise', pack: 'elemental', mix: { 'Meta Blue': 0.5, Plum: 0.5 }, mood: 'sunset', title: 'Elemental: Meta Blue and Plum at 50% each, the other colors off. Sunrise, seed 1' },
]

const frames = CASES.map((c) => ({ id: c.key, mood: c.mood, pack: c.pack, seed: 1, format: '16x9', mix: c.mix }))
const copy = frozenCopy(base)
let before
try {
  before = await renderFrames(frames, { root: copy, long })
} finally {
  fs.rmSync(copy, { recursive: true, force: true })
}
const after = await renderFrames(frames, { long })
const framesDir = path.join(OUT, 'final', 'frames')
for (const c of CASES) {
  const [a, b] = [before.get(c.key), after.get(c.key)]
  if (a.error || b.error) throw new Error(`${c.key}: ${a.error ?? b.error}`)
  await savePng(a, path.join(framesDir, `${c.key}-today.png`))
  await savePng(b, path.join(framesDir, `${c.key}-final.png`))
  const file = path.join(out, `final-${c.key}.jpg`)
  const cells = [
    { image: a, caption: ['Today'] },
    { image: b, caption: ['Light blue instead of white'] },
  ]
  await sheet(file, [{ label: [], cells }], { title: c.title, cell: 900, labelWidth: 12, text: 20 })
  console.log(`wrote ${file}`)
}
