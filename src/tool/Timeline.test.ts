import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Scene } from '@/light'
import { belowWidth, Preview } from './Preview'
import { LOOP_LABEL, PAUSE_LABEL, PLAY_LABEL, Timeline, TRACK_INSET, type TimelineProps } from './Timeline'

const noop = () => {}
const timeline = (time: number, playing: boolean, extra: Partial<TimelineProps> = {}) =>
  renderToStaticMarkup(
    createElement(Timeline, {
      time,
      playing,
      onToggle: noop,
      onToggleLoop: noop,
      onScrub: noop,
      onSeek: noop,
      onDurationChange: noop,
      onPrepare: noop,
      ...extra,
    }),
  )

describe('the timeline bar', () => {
  it('renders Play, Loop toggle, ruler ticks, clean track lane, playhead needle, and inline duration box', () => {
    const html = timeline(5, false)
    expect(html).toContain(`aria-label="${PLAY_LABEL}"`)
    expect(html).toContain(`aria-label="${LOOP_LABEL}"`)
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain('role="slider"')
    expect(html).toContain('aria-valuemin="0"')
    expect(html).toContain('aria-valuemax="5"')
    expect(html).toContain('aria-valuenow="5"')
    expect(html).toContain('aria-valuetext="5.0 s"')
    // Ruler markers for default 5 s duration.
    for (const label of ['0s', '1s', '2s', '3s', '4s', '5s']) expect(html).toContain(`>${label}<`)
    // Clean lane with vertical second gridlines, vertical playhead needle, and inline duration field (no keyframes, clip bars, or filled slider bar).
    expect(html).toContain('class="tool-timeline-lane"')
    expect(html).toContain('class="tool-timeline-grid-line"')
    expect(html).toContain('class="tool-timeline-playhead-stem"')
    expect(html).toContain('aria-label="Duration in seconds"')
    expect(html).toContain('value="5"')
    expect(html).not.toContain('tool-timeline-fill')
    expect(html).not.toContain('tool-timeline-keyframe')
    expect(html).not.toContain('tool-timeline-reveal')
    expect(html).not.toContain('tool-timeline-hold')
  })

  it('has only icons in Play and Loop buttons, with the track after controls and duration box at the right', () => {
    const html = timeline(2, false, { loop: true })
    const play = html.match(/<button[^>]*class="tool-timeline-play"[^>]*>([\s\S]*?)<\/button>/)
    expect(play?.[1]).toMatch(/^<svg[^>]*aria-hidden="true"[^>]*>[\s\S]*<\/svg>$/)
    const loop = html.match(/<button[^>]*class="tool-timeline-loop"[^>]*>([\s\S]*?)<\/button>/)
    expect(loop?.[1]).toMatch(/^<svg[^>]*aria-hidden="true"[^>]*>[\s\S]*<\/svg>$/)
    expect(html).toContain('aria-pressed="true"')
    expect(html.indexOf('class="tool-timeline-track"')).toBeGreaterThan(html.indexOf('class="tool-timeline-loop"'))
    expect(html.indexOf('class="tool-timeline-duration"')).toBeGreaterThan(html.indexOf('class="tool-timeline-track"'))
  })

  it('reads Pause while it plays', () => {
    const html = timeline(1.24, true)
    expect(html).toContain(`aria-label="${PAUSE_LABEL}"`)
    expect(html).not.toContain(`aria-label="${PLAY_LABEL}"`)
    expect(html).toContain('aria-valuenow="1.2"')
    expect(html).toContain('aria-valuetext="1.2 s"')
  })

  it('positions the playhead along the track by time and duration', () => {
    const span = 2 * TRACK_INSET
    expect(timeline(0, false)).toContain(`class="tool-timeline-playhead" style="left:calc(${TRACK_INSET}px + (100% - ${span}px) * 0)"`)
    expect(timeline(2.5, false)).toContain(`class="tool-timeline-playhead" style="left:calc(${TRACK_INSET}px + (100% - ${span}px) * 0.5)"`)
    expect(timeline(5, false)).toContain(`class="tool-timeline-playhead" style="left:calc(${TRACK_INSET}px + (100% - ${span}px) * 1)"`)
  })

  it('updates ruler labels and duration field for custom durations', () => {
    const html = timeline(4, false, { duration: 8 })
    expect(html).toContain('aria-valuemax="8"')
    expect(html).toContain('aria-valuenow="4"')
    expect(html).toContain('value="8"')
    for (const label of ['0s', '1s', '2s', '4s', '8s']) expect(html).toContain(`>${label}<`)

    const short = timeline(1.5, false, { duration: 3 })
    expect(short).toContain('aria-valuemax="3"')
    expect(short).toContain('value="3"')
    for (const label of ['0s', '1s', '2s', '3s']) expect(short).toContain(`>${label}<`)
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
