// The slider-sweep steps flagged in one run and not in another (slider-sweep.mjs steps.json), with each step's change
// in both runs, and how many each run flags.
//   node prototypes/two-color-fix/tools/sweep-diff.mjs <today dir> <new dir>
import fs from 'node:fs'
import path from 'node:path'

const [a, b] = process.argv.slice(2).map((dir) => JSON.parse(fs.readFileSync(path.join(dir, 'steps.json'), 'utf8')))
const key = (r) => `${r.mood} s${r.seed} ${r.pack} ${r.color}`
const runsA = new Map(a.runs.map((r) => [key(r), r]))
const stepKey = (f) => f.step.join('-')
let added = 0
let gone = 0
for (const r of b.runs) {
  const old = runsA.get(key(r))
  const was = new Set((old?.flags ?? []).map(stepKey))
  const now = new Set((r.flags ?? []).map(stepKey))
  for (const f of r.flags ?? []) {
    if (was.has(stepKey(f))) continue
    added++
    const i = r.values.indexOf(f.step[0])
    const before = old?.steps[old.values.indexOf(f.step[0])]?.mean
    console.log(`new: ${key(r)} ${stepKey(f)}%: ${r.steps[i].mean.toFixed(4)} (today ${before?.toFixed(4)}), ${f.ratio.toFixed(1)}x; steps ${r.steps.map((s) => s.mean.toFixed(3)).join(' ')}`)
  }
  for (const s of was) if (!now.has(s)) gone++
}
const count = (s) => s.runs.reduce((n, r) => n + (r.flags?.length ?? 0), 0)
console.log(`flagged: ${count(a)} before, ${count(b)} after; ${added} new, ${gone} no longer flagged`)
