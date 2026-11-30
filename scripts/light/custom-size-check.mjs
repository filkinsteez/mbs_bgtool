// Custom size check: drives the Format dropdown's Custom size on the tool page in system Chrome (Playwright), as a user
// would, and checks what the panel, the link, Share, the history and an export do: the list open on Custom size,
// picking it, typing in Width and Height (in range, out of range, empty, not a number, "1,200 px", the arrow keys),
// the link's format=custom&size=..., the preview's shape, Share's link, the history entry, a reload of the link, and
// real exports whose files are read back for their pixel size. Screenshots go in the output folder. It uses a running
// dev server (http://localhost:3102 by default) and never starts one.
// Usage: node scripts/light/custom-size-check.mjs [--url http://localhost:3102] [--out dir]
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from '@playwright/test'
import sharp from 'sharp'
import { parseArgs } from './lib/args.mjs'
import { ROOT } from './lib/harness.mjs'

const args = parseArgs()
const url = typeof args.url === 'string' ? args.url.replace(/\/$/, '') : 'http://localhost:3102'
const outDir = path.resolve(ROOT, typeof args.out === 'string' ? args.out : 'artifacts/custom-size-check')
await mkdir(outDir, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const checks = []
const check = (name, ok, detail) => {
  checks.push({ name, ok: Boolean(ok), detail })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === undefined ? '' : `: ${detail}`}`)
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  const settle = async () => {
    await sleep(300)
    await page.waitForFunction(() => document.querySelector('.tool-frame canvas')?.dataset.settled === 'true', null, { timeout: 120_000 })
  }
  const query = () => page.evaluate(() => Object.fromEntries(new URLSearchParams(window.location.search)))
  const waitForQuery = async (test, timeout = 3000) => {
    const end = Date.now() + timeout
    let q = await query()
    while (!test(q) && Date.now() < end) {
      await sleep(25)
      q = await query()
    }
    return q
  }
  const field = (label) => page.locator('.tool-size-row', { hasText: label }).locator('input')
  const fieldValues = async () => [await field('Width').inputValue(), await field('Height').inputValue()]
  const typeInto = async (label, text, end = 'Enter') => {
    const input = field(label)
    await input.click()
    await input.press('ControlOrMeta+a')
    if (text === '') await input.press('Backspace')
    else await input.pressSequentially(text)
    if (end === 'Enter') await input.press('Enter')
    else if (end === 'Tab') await input.press('Tab')
    else await input.evaluate((element) => element.blur())
  }
  /** Types both sides, twice over, since each side snaps to what the other allows. */
  const setSize = async (width, height) => {
    for (let round = 0; round < 2; round++) {
      await typeInto('Width', String(width))
      await typeInto('Height', String(height))
    }
  }
  const frameRatio = () =>
    page.evaluate(() => {
      const rect = document.querySelector('.tool-frame').getBoundingClientRect()
      return { width: rect.width, height: rect.height }
    })
  const closedName = () => page.locator('.tool-format-button .dialkit-select-value').innerText()
  const panelShot = (name) => page.locator('.tool-panel').screenshot({ path: path.join(outDir, name) })
  const pageShot = (name) => page.screenshot({ path: path.join(outDir, name) })

  await page.goto(`${url}/?mood=sunset&look=merged&pack=bold&seed=1&format=16x9`, { waitUntil: 'load', timeout: 180_000 })
  await settle()
  check('no Width and Height fields before Custom size is picked', (await page.locator('.tool-size').count()) === 0)

  // The list, moved to its last option with End: Custom size under "Custom".
  await page.locator('.tool-format-button').click()
  await page.locator('.tool-format-list').waitFor()
  await page.locator('.tool-format-list').press('End')
  await sleep(150)
  const groups = await page.locator('.tool-format-group').allInnerTexts()
  check('the list ends with the group Custom', groups.at(-1) === 'Custom', groups.join(' | '))
  const lastOption = await page.locator('.tool-format-option').last().innerText()
  check('its option is Custom size', lastOption.trim() === 'Custom size', lastOption)
  await panelShot('01-list-open-on-custom.png')
  await pageShot('01-list-open-on-custom-page.png')

  await page.locator('.tool-format-list').press('Enter')
  await settle()
  check('the closed dropdown names it Custom size', (await closedName()) === 'Custom size', await closedName())
  check('Custom size starts at the size of the frame shown (16:9 at 4K)', JSON.stringify(await fieldValues()) === JSON.stringify(['3840', '2160']), (await fieldValues()).join(' x '))
  let q = await waitForQuery((value) => value.format === 'custom')
  check('the link has format=custom and the size', q.format === 'custom' && q.size === '3840x2160', `format=${q.format}&size=${q.size}`)
  await panelShot('02-custom-picked.png')

  await typeInto('Width', '1200')
  await typeInto('Height', '628', 'Tab')
  await settle()
  check('typed 1200 and 628 give 1200 x 628', JSON.stringify(await fieldValues()) === JSON.stringify(['1200', '628']), (await fieldValues()).join(' x '))
  q = await waitForQuery((value) => value.size === '1200x628')
  check('the link follows: size=1200x628', q.size === '1200x628', q.size)
  const ratio = await frameRatio()
  check('the preview has the shape of 1200 x 628', Math.abs(ratio.width / ratio.height - 1200 / 628) < 0.01, `${ratio.width.toFixed(1)} x ${ratio.height.toFixed(1)}`)
  await pageShot('03-custom-1200x628-page.png')
  await panelShot('03-custom-1200x628-panel.png')

  // Out of range, empty, not a number, a typed unit, the arrows.
  await typeInto('Width', '99999')
  check('a width past 4 to 1 snaps to 2512 next to 628', (await fieldValues())[0] === '2512', (await fieldValues())[0])
  await typeInto('Width', '')
  check('an empty width goes back to 2512', (await fieldValues())[0] === '2512', (await fieldValues())[0])
  await typeInto('Width', 'abc', 'blur')
  check('a width that is not a number goes back to 2512 on blur', (await fieldValues())[0] === '2512', (await fieldValues())[0])
  await typeInto('Width', '1,200 px')
  check('"1,200 px" is 1200', (await fieldValues())[0] === '1200', (await fieldValues())[0])
  await typeInto('Height', '10')
  check('a height of 10 snaps to 300 next to 1200', (await fieldValues())[1] === '300', (await fieldValues())[1])
  await typeInto('Height', '5000')
  check('a height of 5000 snaps to 3840', (await fieldValues())[1] === '3840', (await fieldValues())[1])
  await field('Height').press('ArrowDown')
  check('ArrowDown takes a pixel off', (await fieldValues())[1] === '3839', (await fieldValues())[1])
  await field('Height').press('Shift+ArrowDown')
  check('Shift+ArrowDown takes 10 off', (await fieldValues())[1] === '3829', (await fieldValues())[1])
  await typeInto('Height', '628')
  await settle()
  q = await waitForQuery((value) => value.size === '1200x628')
  check('back at 1200 x 628', q.size === '1200x628', q.size)

  // The list again, with Custom size chosen: its check mark and an icon in the custom shape.
  await page.locator('.tool-format-button').click()
  await page.locator('.tool-format-list').waitFor()
  await sleep(150)
  const checked = await page.locator('.tool-format-option[aria-selected="true"]').innerText()
  check('the open list marks Custom size', checked.trim() === 'Custom size', checked)
  await panelShot('04-list-open-custom-chosen.png')
  await page.locator('.tool-format-list').press('Escape')

  // Share copies the link with the size.
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  await sleep(300)
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  check('Share copies the link with format=custom&size=1200x628', copied.includes('format=custom&size=1200x628'), copied)

  // Exports, read back for their pixel size.
  const exportAt = async (label) => {
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 180_000 }), page.getByRole('button', { name: 'Export', exact: true }).click()])
    const file = path.join(outDir, download.suggestedFilename())
    await download.saveAs(file)
    const meta = await sharp(file).metadata()
    check(`the export at ${label} is ${meta.width} x ${meta.height}, named ${download.suggestedFilename()}`, `${meta.width}x${meta.height}` === label && download.suggestedFilename().includes(`-${label}-`))
    await page.waitForFunction(() => [...document.querySelectorAll('.dialkit-button')].some((b) => b.textContent?.trim() === 'Export'), null, { timeout: 60_000 })
    return file
  }
  await exportAt('1200x628')

  for (const [width, height] of [
    [3840, 960],
    [960, 3840],
    [64, 64],
  ]) {
    await setSize(width, height)
    await settle()
    check(`the fields reach ${width} x ${height}`, JSON.stringify(await fieldValues()) === JSON.stringify([String(width), String(height)]), (await fieldValues()).join(' x '))
    await pageShot(`05-custom-${width}x${height}-page.png`)
    await exportAt(`${width}x${height}`)
  }

  // The history keeps each size settled on, not the sizes passed while typing, and a reload of the link opens on it.
  await setSize(1200, 628)
  await field('Height').evaluate((element) => element.blur())
  await settle()
  await sleep(1000)
  const names = await page.locator('.tool-history-item').evaluateAll((items) => items.map((item) => item.getAttribute('aria-label')))
  const sizes = names.map((name) => /(\d+) × (\d+)/.exec(name ?? '')?.slice(1, 3).join('x')).filter(Boolean)
  check(
    'the history has the sizes settled on and none passed while typing',
    ['1200x628', '3840x960', '960x3840', '64x64'].every((size) => sizes.includes(size)) && !sizes.some((size) => ['1200x2160', '1200x300', '960x240', '64x240'].includes(size)),
    names.join(' | '),
  )
  await pageShot('06-history.png')
  const link = await page.evaluate(() => window.location.href)
  await page.goto(link, { waitUntil: 'load' })
  await settle()
  check('a reload of the link opens on Custom size 1200 x 628', (await closedName()) === 'Custom size' && JSON.stringify(await fieldValues()) === JSON.stringify(['1200', '628']), `${await closedName()} ${(await fieldValues()).join(' x ')}`)

  // Another format hides the fields and leaves the size out of the link.
  await page.locator('.tool-format-button').click()
  await page.locator('.tool-format-option', { hasText: '9:16' }).click()
  await settle()
  q = await waitForQuery((value) => value.format === '9x16')
  check('9:16 hides the fields and the link has no size', (await page.locator('.tool-size').count()) === 0 && q.format === '9x16' && q.size === undefined, JSON.stringify(q))

  check('no errors on the page', errors.length === 0, errors.slice(0, 5).join(' | '))
} finally {
  await browser.close()
}

const failed = checks.filter((item) => !item.ok)
const summary = [
  '# Custom size check',
  '',
  `${new Date().toISOString()}, ${url}. ${checks.length - failed.length} of ${checks.length} checks pass.`,
  '',
  ...checks.map((item) => `- ${item.ok ? 'ok' : 'FAIL'}: ${item.name}${item.detail === undefined ? '' : ` (${item.detail})`}`),
  '',
]
await writeFile(path.join(outDir, 'summary.md'), summary.join('\n'))
console.log(`${checks.length - failed.length} of ${checks.length} checks pass; screenshots and summary in ${path.relative(process.cwd(), outDir)}`)
process.exitCode = failed.length ? 1 : 0
