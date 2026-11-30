import sharp from 'sharp'
import { LIN, oklab } from '../../../scripts/light/lib/banding.mjs'
const files = process.argv.slice(2)
for (const file of files) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const { width: w, height: h } = info
  const at = (x, y) => { const i = 3 * (Math.round(y) * w + Math.round(x)); const [L, a, b] = oklab([LIN[data[i]], LIN[data[i + 1]], LIN[data[i + 2]]]); return [L, Math.hypot(a, b), (Math.atan2(b, a) * 180 / Math.PI + 360) % 360] }
  // From bottom-left to top-right, and from left-middle to right-middle
  const line = (x0, y0, x1, y1, n = 13) => Array.from({ length: n }, (_, k) => at(x0 + (x1 - x0) * k / (n - 1), y0 + (y1 - y0) * k / (n - 1)))
  const fmt = (p) => p.map(([L, C, H]) => `${L.toFixed(2)}/${C.toFixed(2)}`).join(' ')
  console.log(file.split('/').pop())
  console.log('  diag BL->TR  ', fmt(line(2, h - 3, w - 3, 2)))
  console.log('  left col B->T', fmt(line(10, h - 3, 10, 2)))
  console.log('  row 75% L->R ', fmt(line(2, h * 0.75, w - 3, h * 0.75)))
  const Ls = []
  for (let i = 0; i < w * h; i++) Ls.push(oklab([LIN[data[3 * i]], LIN[data[3 * i + 1]], LIN[data[3 * i + 2]]])[0])
  Ls.sort((a, b) => a - b)
  console.log('  L pct 10/25/50/75/90/99', [0.1, 0.25, 0.5, 0.75, 0.9, 0.99].map((q) => Ls[Math.floor(q * Ls.length)].toFixed(2)).join(' '))
}
