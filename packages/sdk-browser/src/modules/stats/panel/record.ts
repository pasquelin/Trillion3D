import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { StatsSource } from '../collect.ts'
import { capture, pictureOfCanvas, type CaptureOptions, type CaptureRun } from './capture.ts'
import { cadence } from './captureCadence.ts'
import { captureZip, noPicture, pictured, pictureOf, shownOf, stampOf } from './captureZip.ts'

/** The video a record is encoded to, the first the browser offers (WebM; MP4 where it has no
 *  WebM), and its bit rate: high, so a frame of it is a picture to look at. */
const VIDEO_TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']
const VIDEO_BITS_PER_SECOND = 16_000_000

/** The images a record keeps at most: a minute at 60 images a second. */
export const RECORD_MOST = 3_600

/** The stamp each frame shows in its top-left corner: its text's height, a share of the frame's,
 *  never under `STAMP_LEAST_PX`. */
const STAMP_SHARE = 1 / 36,
  STAMP_LEAST_PX = 12

/** The pen of a video's frames, its stamp's font set once: its height (`px`), one character's
 *  advance (`advance`: the font is monospace). */
function penOf(canvas: HTMLCanvasElement) {
  const pen = canvas.getContext('2d')!
  const px = Math.max(STAMP_LEAST_PX, Math.round(canvas.height * STAMP_SHARE))
  pen.font = `${px}px ui-monospace, monospace`
  pen.textBaseline = 'top'
  return { pen, px, advance: pen.measureText('0').width }
}

/** Draws `shown` over all of the pen's canvas, its aspect kept (centred, black bars beside where
 *  it differs), then `stamp` (`#image · mm:ss.mmm`) in the top-left corner. */
function drawFrame(
  { pen, px, advance }: ReturnType<typeof penOf>,
  shown: HTMLCanvasElement,
  stamp: string,
) {
  const { width, height } = pen.canvas
  const drawn = pictureOfCanvas('native', shown),
    scale = Math.min(width / drawn.width, height / drawn.height)
  const w = drawn.width * scale,
    h = drawn.height * scale
  if (Math.round(w) < width || Math.round(h) < height) {
    pen.fillStyle = '#000'
    pen.fillRect(0, 0, width, height)
  }
  pen.drawImage(shown, (width - w) / 2, (height - h) / 2, w, h)
  pen.fillStyle = 'rgba(0, 0, 0, 0.6)'
  pen.fillRect(0, 0, advance * stamp.length + px, px * 1.5)
  pen.fillStyle = '#fff'
  pen.fillText(stamp, px / 2, px / 4)
}

/** The encoder of `canvas`'s stream, one frame at each `requestFrame`, started: the first type the
 *  browser offers (`asked`), what it encodes filed in `chunks`, its failure (`failed`) if it stops
 *  on one, `stopped` once it stopped; refused as the browser records none (`CAPTURE_NO_VIDEO`),
 *  the stream's track stopped. */
function encoderOf(canvas: HTMLCanvasElement, chunks: Blob[]) {
  let track: CanvasCaptureMediaStreamTrack | undefined
  try {
    const stream = canvas.captureStream(0)
    track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
    const asked = VIDEO_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
    const recorder = new MediaRecorder(stream, {
      mimeType: asked,
      videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
    })
    const encoder = {
      track,
      recorder,
      asked,
      failed: null as string | null,
      stopped: new Promise<void>((done) => (recorder.onstop = () => done())),
    }
    recorder.ondataavailable = (event) => chunks.push(event.data)
    recorder.onerror = (event) => (encoder.failed = String((event as ErrorEvent).error ?? 'error'))
    recorder.start()
    return encoder
  } catch (error) {
    track?.stop()
    throw new Error(`CAPTURE_NO_VIDEO: the browser records no video of the view (${error})`, {
      cause: error,
    })
  }
}

/** The video of `size` a record draws each image into, frame by frame (`frame`): a canvas of the
 *  page's own (an offscreen one streams none), streamed one frame at each `requestFrame`, encoded
 *  as it comes; `done` the video, its type the encoder's own, with the encoder's failure if it
 *  stopped on one (what it encoded before kept). An encoder that falls behind may drop a frame:
 *  each one shows its image's stamp, the key to its record. */
function videoOf(size: { width: number; height: number }) {
  const canvas = Object.assign(document.createElement('canvas'), size)
  const pen = penOf(canvas)
  const chunks: Blob[] = []
  const encoder = encoderOf(canvas, chunks),
    { track, recorder, asked } = encoder
  let made: Promise<{ blob: Blob; error: string | null }> | undefined
  return {
    /** The image on `shown`, which `metrics` describe, as the video's next frame. */
    frame(shown: HTMLCanvasElement, metrics: FrameMetrics) {
      drawFrame(pen, shown, stampOf(metrics))
      track.requestFrame()
    },
    /** The video, the encoder stopped once (unless it stopped on its own), however many ask. */
    done() {
      return (made ??= (async () => {
        if (recorder.state !== 'inactive') recorder.stop()
        await encoder.stopped
        track.stop()
        const type = recorder.mimeType || asked || 'video/webm'
        return { blob: new Blob(chunks, { type }), error: encoder.failed }
      })())
    },
  }
}

/** The name of a video of `type` in a record's zip. */
const videoFile = (type: string) => `record.${type.startsWith('video/mp4') ? 'mp4' : 'webm'}`

/** The size of a video of a picture `size`: even both ways, as every encoder takes it (H.264's
 *  4:2:0 halves each), 2 at least. */
const evenSize = ({ width, height }: { width: number; height: number }) => ({
  width: Math.max(2, width & ~1),
  height: Math.max(2, height & ~1),
})

/**
 * Records `world` (`CaptureOptions`): every image it shows from the first on (a still view drawn every
 * image meanwhile; a load that withholds its first images waited through, `LOAD_WAIT_MS` at most;
 * an image withheld after the first kept as a record with no frame of the video),
 * each one a frame of a video at the definition chosen, its size the canvas's at the
 * first image, even (a canvas resized after is fitted in it, its aspect kept) — each frame shows its
 * image's stamp (`#image · mm:ss.mmm`) in its top-left corner, the key to its record, since an
 * encoder that falls behind may drop one —, with its record (`capture.ts`); the first image also
 * as a PNG; run as `run` says (`CaptureRun`), cut short (`cut`) at `RECORD_MOST` images or by a
 * stall. Each image is copied into the video in the task that puts it on the canvas — its frame's,
 * or its slot's tick where it is paced: the loop's either way, whose time holds that copy
 * (`video.copiedWhereShown`). One zip (`captureZip`): the video (`record.webm`, `record.mp4`
 * where the browser encodes no WebM), the PNG and `index.json` — the options, where it was cut, the
 * video's file, type, frames asked (the images copied into it) and the encoder's failure, and every image's record in time
 * order (its `clock` the stamp its frame shows).
 */
export async function record(
  world: StatsSource,
  options: CaptureOptions,
  report: () => unknown,
  run: CaptureRun = {},
) {
  let video: ReturnType<typeof videoOf> | undefined
  let first: { rank: number; picture: ReturnType<typeof pictureOf> } | undefined
  let frames = 0
  const pick = cadence({ everyMs: 0, forMs: options.forMs, most: RECORD_MOST })
  // The video ends with the images, whatever ended them (`done` stops it once).
  const captured = await capture(
    world,
    pick,
    (metrics, shown, rank) => {
      video ??= videoOf(evenSize(pictureOfCanvas(options.definition, shown)))
      video.frame(shown, metrics)
      frames++
      first ??= { rank, picture: pictureOf(shown, options.definition) }
    },
    { ...run, ended: () => (void video?.done(), run.ended?.()) },
  )
  if (!video || !first) throw noPicture('the record', shownOf(captured.taken[0]))
  const encoded = await video.done(),
    { rank, picture } = first
  const file = videoFile(encoded.blob.type)
  const made = {
    file,
    type: encoded.blob.type,
    frames,
    stamp: 'top-left',
    copiedWhereShown: true,
    error: encoded.error,
  }
  const png = await picture.png,
    pictures = captured.taken.map(({ metrics }, k) =>
      k === rank ? pictured([metrics, k], options.definition, picture.size, png) : null,
    )
  return captureZip('record', captured, { options, report, extra: { video: made } }, pictures, [
    [file, encoded.blob],
  ])
}
