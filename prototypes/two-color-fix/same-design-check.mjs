// The repo's same-design check (scripts/light/same-design.mjs) on a no-white style: a frozen copy of HEAD with the
// style made the default, the three moods at seeds 1 to 4, the packs at the default mix and each pack's light color at
// 0% (White, Yellow, Lime, Ice). Output in out/same-design-<style>/.
//   node prototypes/two-color-fix/same-design-check.mjs --style 3
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { frozenCopy, OUT } from './lib/render.mjs'

const i = process.argv.indexOf('--style')
const style = i >= 0 ? Number(process.argv[i + 1]) : 3
const out = path.join(OUT, `same-design-${style}`)
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })
const copy = frozenCopy('HEAD')
try {
  const stage = path.join(copy, 'src/light/color/stage.ts')
  const text = fs.readFileSync(stage, 'utf8')
  const set = text.replace('.noWhite ?? 0) as NoWhiteStyle', `.noWhite ?? ${style}) as NoWhiteStyle`)
  if (set === text) throw new Error('no default style to set in stage.ts')
  fs.writeFileSync(stage, set)
  const args = ['scripts/light/same-design.mjs', '--look', 'sunset.merged,contour.merged,rush.split', '--seeds', '1-4', '--mix', 'default,White:0,Yellow:0,Lime:0,Ice:0', '--out', out]
  const r = spawnSync('node', args, { cwd: copy, encoding: 'utf8', maxBuffer: 1 << 26 })
  fs.writeFileSync(path.join(out, 'run.log'), `${r.stdout ?? ''}${r.stderr ?? ''}`)
  console.log(`style ${style}: exit ${r.status}`)
  console.log((r.stdout ?? '').split('\n').slice(-25).join('\n'))
} finally {
  fs.rmSync(copy, { recursive: true, force: true })
}
