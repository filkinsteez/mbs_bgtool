import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Scene } from '@/light'
import { belowWidth, Preview } from './Preview'
import { PAUSE_LABEL, PLAY_LABEL, Timeline, timelineHeight } from './Timeline'
import type { TimelineLayout } from './timelineLayout'

const noop = () => {}
const LAYOUTS: readonly TimelineLayout[] = ['a', 'b']
const timeline = (time: number, playing: boolean, layout: TimelineLayout = 'a') =>
  renderToStaticMarkup(createElement(Timeline, { layout, time, playing, onToggle: noop, onScrub: noop, onSeek: noop, onPrepare: noop }))

describe('the timeline bar', () => {
  it('has Play, the track with its playhead, and the time, with no other words', () => {
    for (const layout of LAYOUTS) {
      const html = timeline(5, false, layout)
      expect(html).toContain(`aria-label="${PLAY_LABEL}"`)
      expect(html).toContain('role="slider"')
      expect(html).toContain('aria-valuemin="0"')
      expect(html).toContain('aria-valuemax="5"')
      expect(html).toContain('aria-valuenow="5"')
      expect(html).toContain('aria-valuetext="5.0 s"')
      expect(html).toContain('>5.0 s / 5.0 s<')
      expect(html.replace(/<[^>]+>/g, ' ').trim().split(/\s+/)).toEqual(['5.0', 's', '/', '5.0', 's'])
    }
  })

  it('puts the time right after Play, and the track after them, in both layouts', () => {
    for (const layout of LAYOUTS) {
      const html = timeline(2, false, layout)
      expect(html).toContain(`data-layout="${layout}"`)
      const play = html.indexOf('class="tool-timeline-play"')
      const time = html.indexOf('class="tool-timeline-time"')
      const track = html.indexOf('class="tool-timeline-track"')
      expect(play).toBeGreaterThan(-1)
      expect(time).toBeGreaterThan(play)
      expect(track).toBeGreaterThan(time)
    }
  })

  it('is one row high in layout A, and the track over Play and the time in layout B', () => {
    expect(timelineHeight('a')).toBe(28)
    expect(timelineHeight('b')).toBe(28 + 6 + 28)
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

  it('puts what it is given under the image, at the height it is given', () => {
    const html = preview({ below: { content: createElement('span', { id: 'under' }, 'under'), height: timelineHeight('b') } })
    expect(html).toMatch(/class="tool-frame"[\s\S]*class="tool-below"[\s\S]*id="under"/)
    expect(html).toMatch(/class="tool-below" style="[^"]*height:62px/)
  })

  it('spans what goes under the image across the stage within its 32 px padding, whatever the image', () => {
    expect(belowWidth(1139)).toBe(1075)
    expect(belowWidth(723)).toBe(659)
    expect(belowWidth(360)).toBe(320)
    expect(belowWidth(300)).toBe(300)
  })
})
