import { describe, expect, it } from 'vitest'
import { exportFileName, FORMAT_SIZES, type Scene } from '@/light'
import type { LightDrag } from './controls'
import { controlNameParts } from './exportImage'
import {
  avcCodecs,
  exportVideo,
  videoBitrate,
  videoFileName,
  videoSize,
  type ChunkLike,
  type EncoderCallbacks,
  type FrameDrawer,
  type VideoDeps,
  type VideoEncoderLike,
  type VideoRequest,
} from './exportVideo'
import { easedProgress, lineAt, MOTION_FPS, MOTION_FRAMES, startShare } from './motion'
import { evenPace, keepPace, keptPace, paceFrom, paceKey, paceLengths, PACE_STEPS, shareAt } from './motionPace'
import { lineAtTime } from './motionTimeline'

const LINE: LightDrag = { from: [0.5, 1.02], to: [0.5, -0.15] }
/** An AVCDecoderConfigurationRecord with one SPS and one PPS; the MP4 writer stores it as is. */
const AVCC = new Uint8Array([1, 0x64, 0x00, 0x28, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x64, 0x00, 0x28, 0x01, 0x00, 0x02, 0x68, 0xee])
/** One length-prefixed NAL unit each: an IDR slice and a non-IDR slice. */
const KEY_NAL = new Uint8Array([0, 0, 0, 4, 0x65, 0x88, 0x84, 0x21])
const DELTA_NAL = new Uint8Array([0, 0, 0, 3, 0x41, 0x9a, 0x02])

/** A scene that only says which line it was drawn for. */
const sceneFor = (line: LightDrag) => ({ line }) as unknown as Scene
const lineOf = (scene: Scene) => (scene as unknown as { line: LightDrag }).line

interface Log {
  draws: LightDrag[]
  pixels: number
  frames: { timestamp: number; duration: number }[]
  closed: number
  encoded: { timestamp: number; keyFrame: boolean; quantizer: number | null }[]
  saved: { blob: Blob; fileName: string }[]
  disposed: boolean
  encoder: FakeEncoder | null
  configs: VideoEncoderConfig[]
}

class FakeEncoder implements VideoEncoderLike {
  state: CodecState = 'unconfigured'
  encodeQueueSize = 0
  private config: VideoEncoderConfig | null = null

  constructor(
    private readonly callbacks: EncoderCallbacks,
    private readonly log: Log,
    private readonly failAt?: number,
  ) {}

  configure(config: VideoEncoderConfig) {
    this.config = config
    this.state = 'configured'
  }

  encode(frame: VideoFrame, options?: VideoEncoderEncodeOptions) {
    const keyFrame = options?.keyFrame ?? false
    this.log.encoded.push({ timestamp: frame.timestamp, keyFrame, quantizer: options?.avc?.quantizer ?? null })
    if (this.log.encoded.length === this.failAt) {
      this.callbacks.error(new Error('The encoder broke'))
      return
    }
    const data = keyFrame ? KEY_NAL : DELTA_NAL
    const chunk: ChunkLike = {
      type: keyFrame ? 'key' : 'delta',
      timestamp: frame.timestamp,
      duration: frame.duration,
      byteLength: data.length,
      copyTo: (destination) => (destination as Uint8Array).set(data),
    }
    const config = this.config!
    this.callbacks.output(chunk, this.log.encoded.length === 1 ? { decoderConfig: { codec: config.codec, codedWidth: config.width, codedHeight: config.height, description: AVCC } } : undefined)
  }

  async flush() {}

  close() {
    this.state = 'closed'
  }
}

function fakeDeps(options: { supported?: (config: VideoEncoderConfig) => boolean; failAt?: number; onDraw?: (count: number) => void } = {}): { deps: VideoDeps; log: Log } {
  const log: Log = { draws: [], pixels: 0, frames: [], closed: 0, encoded: [], saved: [], disposed: false, encoder: null, configs: [] }
  const frame = (timestamp: number, duration: number) => {
    log.frames.push({ timestamp, duration })
    return { timestamp, duration, close: () => log.closed++ } as unknown as VideoFrame
  }
  const drawer: FrameDrawer = {
    async draw(scene) {
      log.draws.push(lineOf(scene))
      options.onDraw?.(log.draws.length)
    },
    frame,
    copy: (_frame, timestamp, duration) => frame(timestamp, duration),
    async pixels(scene, width, height) {
      log.pixels++
      return new Uint8Array(width * height * 4).fill(Math.round(255 * Math.min(1, Math.max(0, -lineOf(scene).to[1]))))
    },
    dispose: () => {
      log.disposed = true
    },
  }
  const deps: VideoDeps = {
    async supported(config) {
      log.configs.push(config)
      return options.supported ? options.supported(config) : true
    },
    encoder(callbacks) {
      log.encoder = new FakeEncoder(callbacks, log, options.failAt)
      return log.encoder
    },
    drawer: () => drawer,
    save: (blob, fileName) => log.saved.push({ blob, fileName }),
  }
  return { deps, log }
}

const request = (lookKey: string, extra: Partial<VideoRequest> = {}): VideoRequest => ({
  sceneAt: sceneFor,
  lightSceneAt: sceneFor,
  line: LINE,
  lookKey,
  frame: FORMAT_SIZES['16:9'],
  fileName: 'test.mp4',
  ...extra,
})

// ------------------------------------------------------------------------------------------- reading the MP4 back

interface Box {
  type: string
  start: number
  body: number
  end: number
}

function boxesIn(view: DataView, start: number, end: number): Box[] {
  const found: Box[] = []
  for (let at = start; at + 8 <= end; ) {
    let size = view.getUint32(at)
    const type = String.fromCharCode(...new Uint8Array(view.buffer, at + 4, 4))
    let header = 8
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8))
      header = 16
    } else if (size === 0) size = end - at
    found.push({ type, start: at, body: at + header, end: at + size })
    at += size
  }
  return found
}

function boxAt(view: DataView, path: string[], from: Box | null = null): Box {
  let box = from
  for (const type of path) {
    const inside = box ? boxesIn(view, box.body, box.end) : boxesIn(view, 0, view.byteLength)
    const next = inside.find((b) => b.type === type)
    if (!next) throw new Error(`No ${type} box in ${path.join(' > ')}`)
    box = next
  }
  return box!
}

/** The avcC box: in stsd (after its version, flags and entry count), in the avc1 entry after its 78 bytes of fields. */
function avcCOf(view: DataView, stbl: Box): Box {
  const stsd = boxAt(view, ['stsd'], stbl)
  const avc1 = boxesIn(view, stsd.body + 8, stsd.end).find((b) => b.type === 'avc1')
  const avcC = avc1 && boxesIn(view, avc1.body + 78, avc1.end).find((b) => b.type === 'avcC')
  if (!avcC) throw new Error('No avc1 > avcC in stsd')
  return avcC
}

/** The MP4's top boxes, its length in seconds, sample count, key frames (1-based) and frame size. */
function readMp4(buffer: ArrayBuffer) {
  const view = new DataView(buffer)
  const top = boxesIn(view, 0, view.byteLength).map((b) => b.type)
  const mvhd = boxAt(view, ['moov', 'mvhd'])
  const v1 = view.getUint8(mvhd.body) === 1
  const timescale = view.getUint32(mvhd.body + (v1 ? 20 : 12))
  const duration = v1 ? Number(view.getBigUint64(mvhd.body + 24)) : view.getUint32(mvhd.body + 16)
  const stbl = boxAt(view, ['moov', 'trak', 'mdia', 'minf', 'stbl'])
  const stsz = boxAt(view, ['stsz'], stbl)
  const samples = view.getUint32(stsz.body + 8)
  const stss = boxAt(view, ['stss'], stbl)
  const keys = Array.from({ length: view.getUint32(stss.body + 4) }, (_, i) => view.getUint32(stss.body + 8 + 4 * i))
  const tkhd = boxAt(view, ['moov', 'trak', 'tkhd'])
  const width = view.getUint32(tkhd.end - 8) / 65536
  const height = view.getUint32(tkhd.end - 4) / 65536
  const avcC = avcCOf(view, stbl)
  return { top, seconds: duration / timescale, samples, keys, width, height, avcC: new Uint8Array(buffer, avcC.body, avcC.end - avcC.body) }
}

// ------------------------------------------------------------------------------------------------------------- tests

describe('video size, codec and name', () => {
  it("has the export's shape at 1920 px on the long side or less, in even pixels", () => {
    expect(videoSize(FORMAT_SIZES['16:9'])).toEqual({ width: 1920, height: 1080 })
    expect(videoSize(FORMAT_SIZES['9:16'])).toEqual({ width: 1080, height: 1920 })
    expect(videoSize(FORMAT_SIZES['1:1'])).toEqual({ width: 1920, height: 1920 })
    expect(videoSize(FORMAT_SIZES['4:5'])).toEqual({ width: 1536, height: 1920 })
    expect(videoSize(FORMAT_SIZES['iphone-16'])).toEqual({ width: 886, height: 1920 })
    expect(videoSize(FORMAT_SIZES.tv)).toEqual({ width: 1920, height: 1080 })
    expect(videoSize({ width: 1200, height: 628 })).toEqual({ width: 1200, height: 628 })
    expect(videoSize({ width: 255, height: 63 })).toEqual({ width: 256, height: 64 })
  })

  it('asks for H.264 High first, then Main and Constrained Baseline, at the lowest level from 4.2 that holds the size', () => {
    expect(avcCodecs(1920, 1080)).toEqual(['avc1.64002a', 'avc1.4d002a', 'avc1.42e02a'])
    expect(avcCodecs(1080, 1920)[0]).toBe('avc1.64002a')
    expect(avcCodecs(1920, 1920)[0]).toBe('avc1.640032')
    expect(avcCodecs(1536, 1920)[0]).toBe('avc1.640032')
    expect(videoBitrate(1920, 1080)).toBeGreaterThan(10_000_000)
  })

  it("is the image export's name with .mp4", () => {
    const scene = { recipe: 'sunset.merged', seed: 1, output: {} } as unknown as Scene
    expect(videoFileName(scene, 'bold', { aspect: '16:9' }, {})).toBe('sunset.merged-bold-16x9-seed1.mp4')
    expect(videoFileName(scene, 'bold', { aspect: '16:9' }, { drag: LINE })).toBe('sunset.merged-bold-16x9-seed1-from50,102-to50,-15.mp4')
    expect(videoFileName(scene, 'bold', { width: 1200, height: 628 }, {})).toBe('sunset.merged-bold-1200x628-seed1.mp4')
    const controls = { drag: LINE, mix: 'meta-blue:25,cyan:75' }
    const image = exportFileName({ id: 'tool', pack: 'bold', scene: { ...scene, output: { grain: 0.5 } } }, 'iphone-16', controlNameParts(controls))
    expect(videoFileName({ ...scene, output: { grain: 0.5 } } as Scene, 'bold', { aspect: 'iphone-16' }, controls)).toBe(image.replace(/\.jpg$/, '.mp4'))
    expect(image).toMatch(/\.jpg$/)
  })
})

describe('Export video', () => {
  it('writes an MP4 of 150 frames at 30 fps, 5 s long: the growth, then the full line held', async () => {
    const lookKey = 'test-video|written'
    const start = startShare(LINE)
    const pace = keepPace(paceKey(lookKey, LINE, start), paceFrom(paceLengths(start, 4), [0.1, 0.5, 0.3, 0.1]))
    const { deps, log } = fakeDeps()
    const progress: number[] = []
    const outcome = await exportVideo(request(lookKey, { onProgress: (done) => progress.push(done) }), deps)

    expect(log.saved).toHaveLength(1)
    expect(log.saved[0].fileName).toBe('test.mp4')
    expect(log.saved[0].blob.type).toBe('video/mp4')
    const mp4 = readMp4(await log.saved[0].blob.arrayBuffer())
    expect(mp4.top[0]).toBe('ftyp')
    expect(mp4.top.indexOf('moov')).toBeLessThan(mp4.top.indexOf('mdat'))
    expect(mp4.samples).toBe(MOTION_FRAMES)
    expect(mp4.seconds).toBeCloseTo(5, 3)
    expect(mp4.keys).toEqual([1, 61, 121])
    expect([mp4.width, mp4.height]).toEqual([1920, 1080])
    expect([...mp4.avcC]).toEqual([...AVCC])
    expect(outcome).toMatchObject({ width: 1920, height: 1080, frames: 150, codec: 'avc1.64002a', quantizer: 10, bytes: (await log.saved[0].blob.arrayBuffer()).byteLength })
    expect(log.configs[0]).toMatchObject({ codec: 'avc1.64002a', bitrateMode: 'quantizer', framerate: 30, avc: { format: 'avc' } })
    expect(log.encoded.every((e) => e.quantizer === 10)).toBe(true)

    // Drawn: the growth's 120 frames by the pace, then the full line once; the hold repeats it.
    expect(log.pixels).toBe(0)
    expect(log.draws).toHaveLength(121)
    expect(log.draws[0]).toEqual(lineAt(LINE, start))
    for (const k of [17, 60, 99]) expect(log.draws[k]).toEqual(lineAt(LINE, shareAt(pace, easedProgress(k / MOTION_FPS))))
    expect(log.draws[120]).toBe(LINE)
    // Each frame is the timeline's line at the frame's time, so the video is what the timeline plays.
    log.draws.forEach((line, k) => expect(line).toEqual(lineAtTime(LINE, pace, k / MOTION_FPS)))
    expect(log.encoded.map((e) => e.timestamp)).toEqual(Array.from({ length: 150 }, (_, k) => Math.round((k * 1e6) / MOTION_FPS)))
    expect(log.closed).toBe(log.frames.length)
    expect(log.encoder?.state).toBe('closed')
    expect(log.disposed).toBe(true)
    expect(progress.at(-1)).toBe(1)
    expect(progress.every((done, i) => i === 0 || done >= progress[i - 1])).toBe(true)
  })

  it("measures the pace first when the timeline hasn't, and keeps it", async () => {
    const lookKey = 'test-video|measured'
    const { deps, log } = fakeDeps()
    const progress: number[] = []
    await exportVideo(request(lookKey, { onProgress: (done) => progress.push(done) }), deps)
    expect(log.pixels).toBe(PACE_STEPS + 1)
    expect(progress[0]).toBeLessThanOrEqual(0.05)
    expect(progress[PACE_STEPS]).toBeCloseTo(0.05, 6)
    expect(keptPace(paceKey(lookKey, LINE, startShare(LINE)))).toBeDefined()
  })

  it('stops on Cancel: an AbortError, nothing saved, the encoder closed and the renderer freed', async () => {
    const lookKey = 'test-video|cancel'
    keepPace(paceKey(lookKey, LINE, startShare(LINE)), evenPace(startShare(LINE)))
    const controller = new AbortController()
    const { deps, log } = fakeDeps({ onDraw: (count) => count === 10 && controller.abort() })
    await expect(exportVideo(request(lookKey, { signal: controller.signal }), deps)).rejects.toMatchObject({ name: 'AbortError' })
    expect(log.saved).toHaveLength(0)
    expect(log.draws.length).toBeLessThanOrEqual(11)
    expect(log.encoder?.state).toBe('closed')
    expect(log.disposed).toBe(true)
  })

  it('fails in plain words, before drawing, when the browser has no H.264 encoder for the size', async () => {
    const { deps, log } = fakeDeps({ supported: () => false })
    await expect(exportVideo(request('test-video|unsupported'), deps)).rejects.toThrow("This browser can't encode H.264 video at 1920 x 1080.")
    expect(log.configs.map((c) => `${c.codec} ${c.bitrateMode}`)).toEqual([
      'avc1.64002a quantizer',
      'avc1.64002a variable',
      'avc1.4d002a quantizer',
      'avc1.4d002a variable',
      'avc1.42e02a quantizer',
      'avc1.42e02a variable',
    ])
    expect(log.draws).toHaveLength(0)
    expect(log.saved).toHaveLength(0)
  })

  it('takes the first profile the browser has', async () => {
    const lookKey = 'test-video|main'
    keepPace(paceKey(lookKey, LINE, startShare(LINE)), evenPace(startShare(LINE)))
    const { deps } = fakeDeps({ supported: (config) => config.codec.startsWith('avc1.4d') })
    expect(await exportVideo(request(lookKey), deps)).toMatchObject({ codec: 'avc1.4d002a', quantizer: 10 })
  })

  it('runs at a bitrate, with no quantizer per frame, where the encoder has no constant quality', async () => {
    const lookKey = 'test-video|bitrate'
    keepPace(paceKey(lookKey, LINE, startShare(LINE)), evenPace(startShare(LINE)))
    const { deps, log } = fakeDeps({ supported: (config) => config.bitrateMode !== 'quantizer' })
    expect(await exportVideo(request(lookKey), deps)).toMatchObject({ codec: 'avc1.64002a', quantizer: null })
    expect(log.configs.at(-1)).toMatchObject({ bitrateMode: 'variable', bitrate: videoBitrate(1920, 1080) })
    expect(log.encoded.every((e) => e.quantizer === null)).toBe(true)
  })

  it('fails when the encoder fails, and saves nothing', async () => {
    const lookKey = 'test-video|broken'
    keepPace(paceKey(lookKey, LINE, startShare(LINE)), evenPace(startShare(LINE)))
    const { deps, log } = fakeDeps({ failAt: 5 })
    await expect(exportVideo(request(lookKey), deps)).rejects.toThrow('The encoder broke')
    expect(log.saved).toHaveLength(0)
    expect(log.disposed).toBe(true)
  })

  it('honors custom duration, exporting duration * 30 frames with proportional 80% growth and 20% hold', async () => {
    const lookKey = 'test-video|custom-duration'
    const start = startShare(LINE)
    const pace = keepPace(paceKey(lookKey, LINE, start), evenPace(start))
    const { deps, log } = fakeDeps()
    const outcome = await exportVideo(request(lookKey, { duration: 3 }), deps)

    expect(outcome.frames).toBe(90)
    const mp4 = readMp4(await log.saved[0].blob.arrayBuffer())
    expect(mp4.samples).toBe(90)
    expect(mp4.seconds).toBeCloseTo(3, 3)
    // 80% of 3 s = 2.4 s -> 72 growth frames + 1 held frame drawn = 73 draws; remaining 17 frames reuse hold.
    expect(log.draws).toHaveLength(73)
    expect(log.draws[71]).not.toBe(LINE)
    expect(log.draws[72]).toBe(LINE)
    log.draws.forEach((line, k) => expect(line).toEqual(lineAtTime(LINE, pace, k / MOTION_FPS, 3)))
    expect(log.closed).toBe(log.frames.length)
  })

  it('exports longer custom durations with matching frame counts', async () => {
    const lookKey = 'test-video|eight-seconds'
    const start = startShare(LINE)
    keepPace(paceKey(lookKey, LINE, start), evenPace(start))
    const { deps, log } = fakeDeps()
    const outcome = await exportVideo(request(lookKey, { duration: 8 }), deps)

    expect(outcome.frames).toBe(240)
    const mp4 = readMp4(await log.saved[0].blob.arrayBuffer())
    expect(mp4.samples).toBe(240)
    expect(mp4.seconds).toBeCloseTo(8, 3)
    // 80% of 8 s = 6.4 s -> 192 growth frames + 1 held frame drawn = 193 draws.
    expect(log.draws).toHaveLength(193)
  })
})
