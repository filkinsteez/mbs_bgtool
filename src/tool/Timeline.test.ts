import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Scene } from '@/light'
import { SHOW_MOTION } from './motion'
import { VIDEO_LABEL } from './MotionControls'
import { belowWidth, Preview } from './Preview'
import { PAUSE_LABEL, PLAY_LABEL, Timeline, TRACK_INSET, type TimelineProps } from './Timeline'
import { ExportActions, Tool } from './Tool'

const noop = () => {}
const timeline = (time: number, playing: boolean, extra: Partial<TimelineProps> = {}) =>
  renderToStaticMarkup(
    createElement(Timeline, {
      time,
      playing,
      onToggle: noop,
      onScrub: noop,
      onSeek: noop,
      onDurationChange: noop,
      onPrepare: noop,
      ...extra,
    }),
  )

describe('the timeline bar', () => {
  it('renders Play, single ruler track with ticks and playhead needle, and inline duration box, with no loop or black lane', () => {
    const html = timeline(5, false)
    expect(html).toContain(`aria-label="${PLAY_LABEL}"`)
    expect(html).not.toContain('tool-timeline-loop')
    expect(html).not.toContain('aria-label="Loop"')
    expect(html).toContain('role="slider"')
    expect(html).toContain('aria-valuemin="0"')
    expect(html).toContain('aria-valuemax="5"')
    expect(html).toContain('aria-valuenow="5"')
    expect(html).toContain('aria-valuetext="5.0 s"')
    // Ruler markers for default 5 s duration.
    for (const label of ['0s', '1s', '2s', '3s', '4s', '5s']) expect(html).toContain(`>${label}<`)
    // Single refined horizontal ruler track with vertical playhead needle and inline duration field.
    expect(html).toContain('class="tool-timeline-rail"')
    expect(html).toContain('class="tool-timeline-playhead-stem"')
    expect(html).toContain('aria-label="Duration in seconds"')
    expect(html).toContain('value="5"')
    expect(html).not.toContain('tool-timeline-lane')
    expect(html).not.toContain('tool-timeline-grid')
    expect(html).not.toContain('tool-timeline-fill')
    expect(html).not.toContain('tool-timeline-keyframe')
    expect(html).not.toContain('tool-timeline-reveal')
    expect(html).not.toContain('tool-timeline-hold')
  })

  it('has only an icon in the Play button, followed by the track and duration box', () => {
    const html = timeline(2, false)
    const play = html.match(/<button[^>]*class="tool-timeline-play"[^>]*>([\s\S]*?)<\/button>/)
    expect(play?.[1]).toMatch(/^<svg[^>]*aria-hidden="true"[^>]*>[\s\S]*<\/svg>$/)
    expect(html.match(/<button\b/g)).toHaveLength(1)
    expect(html.indexOf('class="tool-timeline-track"')).toBeGreaterThan(html.indexOf('class="tool-timeline-play"'))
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

  it('disables dragging, drag hint, and motion path overlay when draggable is false (Sunrise)', () => {
    const locked = preview({
      draggable: false,
      hint: true,
      path: { from: [0.5, 1.02], to: [0.5, -0.15] },
      pathEnd: [0.5, 0.4],
    })
    expect(locked).toContain('data-draggable="false"')
    expect(locked).not.toContain('tool-hint')
    expect(locked).not.toContain('Drag to reposition the gradient')
    expect(locked).not.toContain('tool-drag-start-light')
    expect(locked).not.toContain('tool-path-end')

    const draggable = preview({ draggable: true, hint: true })
    expect(draggable).not.toContain('data-draggable="false"')
    expect(draggable).toContain('class="tool-hint"')
    expect(draggable).toContain('Drag to reposition the gradient')
    expect(draggable).toContain('tool-drag-start-light')
  })

  it('spans what goes under the image across the stage within its 32 px padding, whatever the image', () => {
    expect(belowWidth(1139)).toBe(1075)
    expect(belowWidth(723)).toBe(659)
    expect(belowWidth(360)).toBe(320)
    expect(belowWidth(300)).toBe(300)
  })
})

describe('motion visibility (SHOW_MOTION)', () => {
  it('keeps motion hidden by default (SHOW_MOTION = false)', () => {
    expect(SHOW_MOTION).toBe(false)
  })

  it('omits the timeline bar and motion path from Tool and puts the Share toast between Preview and History', () => {
    for (const searchParams of [{}, { mood: 'contour', pack: 'bold', seed: '8' }]) {
      const html = renderToStaticMarkup(createElement(Tool, { searchParams }))
      expect(html).not.toContain('tool-timeline')
      expect(html).not.toContain('tool-below')
      expect(html).not.toContain('tool-path-end')
      expect(html).not.toContain(VIDEO_LABEL)
      expect(html).toMatch(/class="tool-stage"[\s\S]*class="tool-toast"[\s\S]*class="tool-history"/)
    }
  })

  it('omits Export video from Step 4 when SHOW_MOTION is false and includes it when true', () => {
    const hidden = renderToStaticMarkup(
      createElement(ExportActions, {
        showMotion: SHOW_MOTION,
        videoStatus: 'idle',
        videoProgress: 0,
        onExportVideo: noop,
        onCancelVideo: noop,
        onShare: noop,
      }),
    )
    expect(hidden).not.toContain(VIDEO_LABEL)
    expect(hidden).toContain('>Share<')

    const shown = renderToStaticMarkup(
      createElement(ExportActions, {
        showMotion: true,
        videoStatus: 'idle',
        videoProgress: 0,
        onExportVideo: noop,
        onCancelVideo: noop,
        onShare: noop,
      }),
    )
    expect(shown).toContain(VIDEO_LABEL)
    expect(shown).toContain('>Share<')
  })
})
