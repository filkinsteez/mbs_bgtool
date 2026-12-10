import { BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } from 'mediabunny'
import { exportFileName, exportSize, LightRenderer, type ExportRequest, type PackId, type Scene } from '@/light'
import { frameAspect, type FrameSize } from '@/light/engine/frame'
import type { LightDrag } from './controls'
import { controlNameParts, download, type NamedControls } from './exportImage'
import { MOTION_FPS, motionFrames, MOTION_SECONDS, startShare } from './motion'
import { drawPixelsWith, keepPace, keptPace, measurePace, nextTask, paceKey, renderWhenReady, throwIfAborted, type DrawPixels } from './motionPace'
import { clampDuration, clampRevealEnd, lineAtTime, TIMELINE_SECONDS } from './motionTimeline'

/**
 * The video's long side in pixels. A 4K video at the export's 2x takes up to 0.6 s a frame in Contour, about three times
 * as long, H.264 can't hold 1:1 or 4:5 at 4K below level 6, which many players don't open, and the file is three to
 * four times the size.
 */
export const VIDEO_LONG_SIDE = 1920
/**
 * Every frame's quantizer where the browser's encoder takes one (constant quality, `bitrateMode: 'quantizer'`). 8-bit
 * H.264 smooths away the dither of long dark gradients at any practical size, so they show faint steps when their
 * contrast is raised; 10 keeps them smoother than 14 or 18, and than Apple's encoder at a bitrate, which spends far
 * fewer bits than asked on these pictures and leaves 16 px blocks.
 */
export const VIDEO_QUANTIZER = 10
/** Otherwise a bitrate of this many bits per pixel and frame. */
const BITS_PER_PIXEL = 0.3
/** A key frame every 2 s. */
const KEY_EVERY = 2 * MOTION_FPS
/** Frames waiting in the encoder before the next one is drawn. */
const MAX_QUEUE = 3
/** The share of the progress bar the pre-pass takes when the timeline hasn't measured the pace already. */
const PACE_SHARE = 0.05

/**
 * H.264 levels by the largest frame (macroblocks) and the most macroblocks a second (H.264 table A-1), from 4.2, whose
 * bitrate limit (62.5 Mbit/s in High) leaves room for a constant-quality stream.
 */
const AVC_LEVELS = [
  { id: '2a', frame: 8704, rate: 522_240 },
  { id: '32', frame: 22_080, rate: 589_824 },
  { id: '33', frame: 36_864, rate: 983_040 },
  { id: '34', frame: 36_864, rate: 2_073_600 },
] as const
/** High, then Main, then Constrained Baseline, for browsers whose encoder lacks the better profiles. */
const AVC_PROFILES = ['6400', '4d00', '42e0'] as const

/** The video's size: the export's shape with its long side at most VIDEO_LONG_SIDE, in even pixels as H.264 needs. */
export function videoSize(frame: FrameSize): { width: number; height: number } {
  const scale = Math.min(1, VIDEO_LONG_SIDE / Math.max(frame.width, frame.height))
  const even = (value: number) => Math.max(2, 2 * Math.round((value * scale) / 2))
  return { width: even(frame.width), height: even(frame.height) }
}

/** The H.264 codec strings to try for a size, best profile first, each at the lowest level that holds the size at MOTION_FPS. */
export function avcCodecs(width: number, height: number): string[] {
  const frame = Math.ceil(width / 16) * Math.ceil(height / 16)
  const level = AVC_LEVELS.find((l) => frame <= l.frame && frame * MOTION_FPS <= l.rate) ?? AVC_LEVELS[AVC_LEVELS.length - 1]
  return AVC_PROFILES.map((profile) => `avc1.${profile}${level.id}`)
}

export const videoBitrate = (width: number, height: number) => Math.round(width * height * MOTION_FPS * BITS_PER_PIXEL)

/**
 * The video's file name: the image export's name for the same state, with .mp4 in place of .jpg. `size` names the
 * export's size as the image export asks for it: a format (`{ aspect: '16:9' }`) or a size in pixels.
 */
export function videoFileName(scene: Scene, pack: PackId, size: Pick<ExportRequest, 'aspect' | 'width' | 'height'>, controls: NamedControls): string {
  return exportFileName({ id: 'tool', pack, scene }, exportSize(size).label, controlNameParts(controls)).replace(/\.jpg$/, '.mp4')
}

/** The parts of WebCodecs' VideoEncoder the export uses. */
export interface VideoEncoderLike {
  readonly state: CodecState
  readonly encodeQueueSize: number
  configure(config: VideoEncoderConfig): void
  encode(frame: VideoFrame, options?: VideoEncoderEncodeOptions): void
  flush(): Promise<void>
  close(): void
}

/** The parts of an EncodedVideoChunk the export reads. */
export type ChunkLike = Pick<EncodedVideoChunk, 'type' | 'timestamp' | 'duration' | 'byteLength' | 'copyTo'>

export interface EncoderCallbacks {
  output: (chunk: ChunkLike, meta?: EncodedVideoChunkMetadata) => void
  error: (error: Error) => void
}

/** Draws the video's frames offscreen and hands them to the encoder. */
export interface FrameDrawer {
  /** Draws a scene at the video's size, at 2x like the image export. */
  draw(scene: Scene): Promise<void>
  /** The last drawn picture as a frame at this time (microseconds). */
  frame(timestamp: number, duration: number): VideoFrame
  /** The same picture at another time. */
  copy(frame: VideoFrame, timestamp: number, duration: number): VideoFrame
  /** Small 1x renders read back, for the pre-pass. */
  pixels: DrawPixels
  dispose(): void
}

/** What the export takes from the browser; tests give their own. */
export interface VideoDeps {
  supported(config: VideoEncoderConfig): Promise<boolean>
  encoder(callbacks: EncoderCallbacks): VideoEncoderLike
  drawer(width: number, height: number, aspect: number, signal?: AbortSignal): FrameDrawer
  save(blob: Blob, fileName: string): void
}

export interface VideoRequest {
  /** The picture at a line: the colors, mix and filter the panel shows. */
  sceneAt: (line: LightDrag) => Scene
  /** The light alone at a line, which the pre-pass measures (`PaceRequest.sceneAt`). */
  lightSceneAt: (line: LightDrag) => Scene
  /** The full line. */
  line: LightDrag
  /** The look, seed and frame, to find a pace the timeline has measured (`paceKey`). */
  lookKey: string
  /** The image export's size in pixels, which sets the video's shape. */
  frame: FrameSize
  fileName: string
  /** Total duration of the clip in seconds; defaults to TIMELINE_SECONDS (5 s). */
  duration?: number
  /** Seconds from the start when the reveal finishes; defaults to MOTION_SECONDS (4 s), clamped to duration. */
  revealEnd?: number
  signal?: AbortSignal
  /** The share of the export done, 0 to 1. */
  onProgress?: (done: number) => void
}

export interface VideoOutcome {
  fileName: string
  width: number
  height: number
  frames: number
  codec: string
  /** The quantizer of every frame, or null when the encoder ran at a bitrate. */
  quantizer: number | null
  bytes: number
  ms: number
}

function browserDrawer(width: number, height: number, aspect: number, signal?: AbortSignal): FrameDrawer {
  const canvas = new OffscreenCanvas(width, height)
  const renderer = new LightRenderer(canvas)
  return {
    draw: (scene) => renderWhenReady(renderer, scene, { width, height, aspect, supersample: 2, present: true }, signal),
    frame: (timestamp, duration) => new VideoFrame(canvas, { timestamp, duration, alpha: 'discard' }),
    copy: (frame, timestamp, duration) => new VideoFrame(frame, { timestamp, duration }),
    pixels: drawPixelsWith(renderer, signal),
    dispose: () => renderer.dispose(),
  }
}

const BROWSER: VideoDeps = {
  async supported(config) {
    if (typeof VideoEncoder === 'undefined') return false
    try {
      return (await VideoEncoder.isConfigSupported(config)).supported === true
    } catch {
      return false
    }
  },
  encoder: (callbacks) => new VideoEncoder(callbacks),
  drawer: browserDrawer,
  save: download,
}

/** The first encoder config the browser takes for this size: the best profile, at constant quality where it can. */
async function encoderConfig(width: number, height: number, deps: VideoDeps): Promise<{ config: VideoEncoderConfig; quantizer: number | null }> {
  for (const codec of avcCodecs(width, height)) {
    const base: VideoEncoderConfig = { codec, width, height, framerate: MOTION_FPS, latencyMode: 'quality', avc: { format: 'avc' } }
    const quality: VideoEncoderConfig = { ...base, bitrateMode: 'quantizer' }
    if (await deps.supported(quality)) return { config: quality, quantizer: VIDEO_QUANTIZER }
    const rate: VideoEncoderConfig = { ...base, bitrateMode: 'variable', bitrate: videoBitrate(width, height) }
    if (await deps.supported(rate)) return { config: rate, quantizer: null }
  }
  throw new Error(`This browser can't encode H.264 video at ${width} x ${height}.`)
}

/**
 * Renders the timeline's motion offscreen frame by frame, frame k at k / MOTION_FPS seconds on the timeline
 * (`lineAtTime`), in the export's shape up to VIDEO_LONG_SIDE and at 2x, encodes it as H.264 with the browser's
 * VideoEncoder and writes an MP4 of `round(duration * MOTION_FPS)` frames at MOTION_FPS: the growth over `revealEnd`,
 * then the full line held for the rest of `duration`. Saves it under `fileName`. An aborted signal stops it with an
 * AbortError and saves nothing.
 */
export async function exportVideo(request: VideoRequest, deps: VideoDeps = BROWSER): Promise<VideoOutcome> {
  const started = performance.now()
  const { signal } = request
  const progress = request.onProgress ?? (() => {})
  const durationSeconds = clampDuration(request.duration ?? TIMELINE_SECONDS)
  const revealEnd = clampRevealEnd(request.revealEnd ?? Math.min(MOTION_SECONDS, durationSeconds), durationSeconds)
  const totalFrames = motionFrames(durationSeconds)
  const growthFrames = Math.min(totalFrames, Math.ceil(revealEnd * MOTION_FPS - 1e-9))
  const drawnFrames = Math.min(totalFrames, growthFrames + 1)
  const { width, height } = videoSize(request.frame)
  const aspect = frameAspect(request.frame.width, request.frame.height)
  throwIfAborted(signal)
  const { config, quantizer } = await encoderConfig(width, height, deps)
  const frameOptions = quantizer === null ? {} : { avc: { quantizer } }
  throwIfAborted(signal)
  const drawer = deps.drawer(width, height, aspect, signal)
  const target = new BufferTarget()
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target })
  const source = new EncodedVideoPacketSource('avc')
  output.addVideoTrack(source, { frameRate: MOTION_FPS })
  let encoder: VideoEncoderLike | null = null
  let hold: VideoFrame | null = null
  let failure: unknown = null
  let muxing: Promise<void> = Promise.resolve()
  try {
    await output.start()
    encoder = deps.encoder({
      // Chunks come in decode order, and the muxer takes them in that order.
      output(chunk, meta) {
        const data = new Uint8Array(chunk.byteLength)
        chunk.copyTo(data)
        const packet = new EncodedPacket(data, chunk.type, chunk.timestamp / 1e6, (chunk.duration ?? 0) / 1e6)
        const added = muxing.then(() => source.add(packet, meta))
        added.catch((error: unknown) => {
          failure ??= error
        })
        muxing = added
      },
      error(error) {
        failure ??= error
      },
    })
    encoder.configure(config)

    const start = startShare(request.line)
    const key = paceKey(request.lookKey, request.line, start)
    const known = keptPace(key)
    const paceShare = known ? 0 : PACE_SHARE
    const pace =
      known ??
      keepPace(
        key,
        await measurePace({ sceneAt: request.lightSceneAt, line: request.line, start, aspect }, drawer.pixels, {
          signal,
          onProgress: (done) => progress(PACE_SHARE * done),
        }),
      )

    for (let k = 0; k < totalFrames; k++) {
      await nextTask()
      throwIfAborted(signal)
      if (failure) throw failure
      const seconds = k / MOTION_FPS
      const timestamp = Math.round(seconds * 1e6)
      const duration = Math.round(((k + 1) / MOTION_FPS) * 1e6) - timestamp
      let frame: VideoFrame
      if (seconds < revealEnd - 1e-9) {
        await drawer.draw(request.sceneAt(lineAtTime(request.line, pace, seconds, revealEnd)))
        frame = drawer.frame(timestamp, duration)
      } else if (!hold) {
        await drawer.draw(request.sceneAt(lineAtTime(request.line, pace, seconds, revealEnd)))
        hold = drawer.frame(timestamp, duration)
        frame = drawer.copy(hold, timestamp, duration)
      } else {
        frame = drawer.copy(hold, timestamp, duration)
      }
      try {
        encoder.encode(frame, { keyFrame: k % KEY_EVERY === 0, ...frameOptions })
      } finally {
        frame.close()
      }
      while (encoder.encodeQueueSize > MAX_QUEUE && !failure) await nextTask()
      progress(paceShare + (1 - paceShare) * 0.99 * (Math.min(k + 1, drawnFrames) / drawnFrames))
    }
    await encoder.flush()
    await muxing
    if (failure) throw failure
    throwIfAborted(signal)
    await output.finalize()
    const buffer = target.buffer
    if (!buffer) throw new Error('The MP4 writer returned no file.')
    deps.save(new Blob([buffer], { type: 'video/mp4' }), request.fileName)
    progress(1)
    return { fileName: request.fileName, width, height, frames: totalFrames, codec: config.codec, quantizer, bytes: buffer.byteLength, ms: performance.now() - started }
  } catch (error) {
    if (output.state === 'pending' || output.state === 'started') await output.cancel().catch(() => undefined)
    throw error
  } finally {
    hold?.close()
    if (encoder && encoder.state !== 'closed') encoder.close()
    drawer.dispose()
  }
}
