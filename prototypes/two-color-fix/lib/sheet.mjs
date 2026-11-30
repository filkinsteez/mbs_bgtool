// Labelled sheets: rows of images with a label column on the left and a caption under each image.
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)
const text = (x, y, s, size = 12, fill = '#ddd', weight = 'normal') =>
  `<text x="${x}" y="${y}" font-family="Helvetica" font-size="${size}" font-weight="${weight}" fill="${fill}">${esc(s)}</text>`

/**
 * rows: [{ label: string | string[], cells: [{ image: { rgb, width, height } | null, caption?: string | string[], captionFill? }] }]
 * heads: column titles. text: the caption's font size (the title's is 4 px more). Writes a JPEG.
 */
export async function sheet(file, rows, { title = '', heads = [], cell = 300, labelWidth = 150, notes = [], text: size = 11 } = {}) {
  const parts = []
  const width = labelWidth + rows.reduce((m, r) => Math.max(m, r.cells.length), heads.length) * (cell + 6) + 6
  const line = Math.round(size * 1.3)
  let top = 8
  if (title) {
    parts.push({ input: svg(width, line + 9, text(8, size + 5, title, size + 4, '#fff', 'bold')), left: 0, top })
    top += line + 11
  }
  for (const note of notes) {
    parts.push({ input: svg(width, 16, text(8, 12, note, 11, '#bbb')), left: 0, top })
    top += 16
  }
  if (heads.length) {
    top += 4
    parts.push({ input: svg(width, 18, heads.map((h, k) => text(labelWidth + k * (cell + 6), 13, h, 12, '#e8c870', 'bold')).join('')), left: 0, top })
    top += 20
  }
  for (const row of rows) {
    let h = 0
    for (const [k, c] of row.cells.entries()) {
      if (!c) continue
      const left = labelWidth + k * (cell + 6)
      let ih = 0
      if (c.image && !c.image.error) {
        const w = c.image.width >= c.image.height ? cell : Math.round((cell * c.image.width) / c.image.height)
        const buf = await sharp(c.image.rgb, { raw: { width: c.image.width, height: c.image.height, channels: 3 } }).resize(w).png().toBuffer()
        ih = Math.round((w * c.image.height) / c.image.width)
        parts.push({ input: buf, left, top })
      } else if (c.image?.error) {
        ih = 40
        parts.push({ input: svg(cell, 40, text(4, 16, `error: ${c.image.error}`.slice(0, 50), 10, '#f99')), left, top })
      }
      const caption = [c.caption ?? []].flat()
      if (caption.length) {
        parts.push({ input: svg(cell, line * caption.length + 4, caption.map((s, i) => text(2, size + 1 + line * i, s, size, c.captionFill ?? '#ccc')).join('')), left, top: top + ih + 2 })
        ih += line * caption.length + 6
      }
      h = Math.max(h, ih)
    }
    const label = [row.label ?? []].flat()
    parts.push({ input: svg(labelWidth - 6, Math.max(h, 16 * label.length + 4), label.map((s, i) => text(8, 14 + 16 * i, s, i === 0 ? 12 : 11, i === 0 ? '#fff' : '#aaa', i === 0 ? 'bold' : 'normal')).join('')), left: 0, top })
    top += Math.max(h, 16 * label.length + 4) + 8
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  await sharp({ create: { width, height: top + 4, channels: 3, background: '#161616' } })
    .composite(parts)
    .jpeg({ quality: 86 })
    .toFile(file)
  return file
}
