import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Scene } from '@/light'
import { belowWidth, Preview } from './Preview'
import { PAUSE_LABEL, PLAY_LABEL, Timeline } from './Timeline'

const noop = () => {}
const timeline = (time: number, playing: boolean) =>
  renderToStaticMarkup(createElement(Timeline, { time, playing, onToggle: noop, onScrub: noop, onSeek: noop, onPrepare: noop }))

describe('the timeline bar', () => {
  it('has Play, the track with its playhead, and the time, with no other words', () => {
    const html = timeline(5, false)
    expect(html).toContain(`aria-label="${PLAY_LABEL}"`)
    expect(html).toContain('role="slider"')
    expect(html).toContain('aria-valuemin="0"')
    expect(html).toContain('aria-valuemax="5"')
    expect(html).toContain('aria-valuenow="5"')
    expect(html).toContain('aria-valuetext="5.0 s"')
    expect(html).toContain('>5.0 s / 5.0 s<')
    expect(html.replace(/<[^>]+>/g, ' ').trim().split(/\s+/)).toEqual(['5.0', 's', '/', '5.0', 's'])
  })

  it('holds the icon and the time in the play button, so a press anywhere on it plays or pauses, and the track after it', () => {
    const html = timeline(2, false)
    const button = html.match(/<button[^>]*class="tool-timeline-play"[^>]*>([\s\S]*?)<\/button>/)
    expect(button).not.toBeNull()
    expect(button?.[1]).toMatch(/^<svg[\s\S]*<\/svg><span class="tool-timeline-time" aria-hidden="true">2\.0 s \/ 5\.0 s<\/span>$/)
    expect(html.indexOf('class="tool-timeline-track"')).toBeGreaterThan(html.indexOf('</button>'))
  })

  it('reads Pause while it plays', () => {
    const html = timeline(1.24, true)
    expect(html).toContain(`aria-label="${PAUSE_LABEL}"`)
    expect(html).not.toContain(`aria-label="${PLAY_LABEL}"`)
    expect(html).toContain('aria-valuenow="1.2"')
    expect(html).toContain('>1.2 s / 5.0 s<')
  })

  it('puts the playhead along the track by the time', () => {
    expect(timeline(0, false)).toContain('left:calc(6px + (100% - 12px) * 0)')
    expect(timeline(2.5, false)).toContain('left:calc(6px + (100% - 12px) * 0.5)')
    expect(timeline(5, false)).toContain('left:calc(6px + (100% - 12px) * 1)')
  })
})

describe('the path on the preview', () => {
  const scene = { recipe: 'sunset.merged', seed: 1, colors: [], params: {}, lens: {}, output: {} } as unknown as Scene
  const preview = (props: Record<string, unknown>) =>
    renderToStaticMarkup(
      createElement(Preview, {
        scene,
        exportSize: { width: 3840, height: 2160 },
        paused: false,
        hint: false,
        onDrag: noop,
        onDragging: noop,
        onReset: noop,
        ...props,
      }),
    )

  it('is hidden while the timeline is at the end', () => {
    const html = preview({ path: null, pathEnd: null })
    expect(html).toContain('display:none')
    expect(html).not.toContain('tool-path-end')
  })

  it("shows while the timeline is in use, drawn as the dragged line, with a ring where the light's line ends", () => {
    const html = preview({ path: { from: [0.5, 1.02], to: [0.5, -0.15] }, pathEnd: [0.5, 0.4] })
    expect(html).toContain('display:block')
    expect(html).toContain('marker-start="url(#tool-drag-start-light)"')
    expect(html).toContain('marker-end="url(#tool-drag-end-light)"')
    expect(html.match(/class="tool-path-end"/g)).toHaveLength(2)
    expect(html).toContain('cx="50.000%" cy="40.000%"')
  })

  it('puts what it is given under the image', () => {
    const html = preview({ below: createElement('span', { id: 'under' }, 'under') })
    expect(html).toMatch(/class="tool-frame"[\s\S]*class="tool-below"[\s\S]*id="under"/)
  })

  it('spans what goes under the image across the stage within its 32 px padding, whatever the image', () => {
    expect(belowWidth(1139)).toBe(1075)
    expect(belowWidth(723)).toBe(659)
    expect(belowWidth(360)).toBe(320)
    expect(belowWidth(300)).toBe(300)
  })
})
