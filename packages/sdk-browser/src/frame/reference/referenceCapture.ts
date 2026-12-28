import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import type { FrameMetrics, FrameVerdict } from '../../../../sdk-core/src/contracts/metrics.ts'
import { CLOCK_ONLY, type DrawnBecause } from '../../diagnostic/why/names.ts'
import type { ExactModeKeep, ExactMode } from './referenceMode.ts'
import { sampleOffsets } from './referenceSamples.ts'
import type { ReferenceStand } from './referenceStand.ts'

/** What a reference capture reads of a frame. */
export type ReferenceMetrics = Pick<
  FrameMetrics,
  | 'frameHeld'
  | 'besideAwaited'
  | 'frameVerdict'
  | 'drawnBecause'
  | 'shadowResolutionBias'
  | 'renderWidth'
  | 'renderHeight'
>

/** What a reference capture reaches the session by: its frames, its image, the main view stood for it. */
export interface ReferenceInputs {
  /** Draws a frame of the main view, with no step of the world; its metrics are `metrics()`'s. */
  render(): unknown
  /** The metrics of the frame drawn last. */
  metrics(): ReferenceMetrics
  /** The image shown, bottom row first, at the canvas's size. */
  read(): Promise<Uint8Array>
  /** Lets the work a frame left in flight land: pages, shadows, compiles, the cut's readback. */
  settle(): Promise<void>
  /** Stands the main view for the capture, until its release (`Engine.standReference`). */
  stand(): ReferenceStand
  /** The wall clock, ms: what a hold's seconds are counted on. */
  now(): number
}

/** The verdicts of a frame that drew a new image of the view: a sample is one of these, never a
 *  frame held, nor one withheld from the screen, nor one asked and not drawn (`notDrawn`), which
 *  advanced no temporal clock and is drawn again at the same offset. */
const NEW_IMAGE: ReadonlySet<FrameVerdict | null | undefined> = new Set([
  'drawn',
  'noiseFinal',
  'swapped',
  'drawnOwed',
])

/** The size a frame was drawn at, 0 × 0 while it drew no image. */
const sizeOf = (metrics: ReferenceMetrics) => [metrics.renderWidth ?? 0, metrics.renderHeight ?? 0]

/** Whether the reason a frame was drawn by is owed to a clock alone (`CLOCK_ONLY`): a frame drawn
 *  for it while the world's clock stands holds the image the hold would. */
const owedToClock = (reason: string | null | undefined) =>
  !!reason && Object.hasOwn(CLOCK_ONLY, reason) && CLOCK_ONLY[reason as DrawnBecause]

/** The view holds its image: no view beside is awaited for a light that may change it, and the frame held it still, or drew it only for a clock
 *  that stands. */
const held = (metrics: ReferenceMetrics) =>
  !metrics.besideAwaited &&
  ((metrics.frameHeld === true && metrics.frameVerdict === 'still') ||
    owedToClock(metrics.drawnBecause))

/** Shadows that draw coarser than they ask because of their page pool (`shadowResolutionBias` above
 *  0, `pagedShadowStats.ts`): a pool the GPU budget shrank, or a full one whose fill raised the maps'
 *  resolution bias. Such an image never passes for the reference. */
const shadowsReduced = (bias: number) =>
  new EngineError(
    'REFERENCE_SHADOWS_REDUCED',
    'The shadows draw coarser than asked, their page pool short: no reference is drawn',
    { shadowResolutionBias: bias },
  )

/** The longest delay a timer takes (2^31 − 1 ms, about 24.8 days): a longer one fires at once. */
const LONGEST_TIMER = 2 ** 31 - 1

/** The bound a capture's frames wait for their readbacks within: the time it ends at on the
 *  capture's clock (`ReferenceInputs.now`), the hold's or the samples', and the refusal past it. */
type Bound = { endsAt: number; late(): EngineError }

/**
 * Every readback the frames drawn so far sent home (`ReferenceStand.landed`), within `bound` from
 * `now`, the capture's clock as last read (no read of its own; the timer held to `LONGEST_TIMER`):
 * past it, refused by name (`Bound.late`) — a readback that never lands holds no capture — and the
 * wait stopped, landed or refused, so none goes on past it. Waited for
 * after each frame the capture draws, of the hold or a sample, and after each settle: the next
 * frame reads all their answers, whenever the machine's load let them land, so a reference takes
 * the same path each time it is drawn (#1573).
 */
async function landedWithin(stand: ReferenceStand, bound: Bound, now: number) {
  const stop = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(bound.late()), clamp(bound.endsAt - now, 0, LONGEST_TIMER))
  })
  try {
    await Promise.race([stand.landed(stop.signal), late])
  } finally {
    clearTimeout(timer)
    stop.abort()
  }
}

/** The hold's readbacks still in flight at its bound, `holdSeconds`, after `frames` frames and the
 *  seconds gone since `started`, with the verdict of the last frame drawn. */
function holdLate(mode: ExactMode, inputs: ReferenceInputs, started: number, frames: number) {
  const seconds = (inputs.now() - started) / 1000
  return new EngineError(
    'REFERENCE_NOT_HELD',
    `The readbacks the view's frames sent did not land within the hold's ${mode.holdSeconds} s: no reference is drawn`,
    { frames, seconds, reason: 'readbacksPending', verdict: inputs.metrics().frameVerdict ?? null },
  )
}

/** The hold's bounds, frames and seconds, from `started` on the clock `now`; whether either is
 *  passed at `frames`. */
const bounded = (mode: ExactMode, now: () => number, started: number, frames: number) =>
  frames >= mode.holdFrames || now() - started >= mode.holdSeconds * 1000

/**
 * Draws the main view until it holds its image, as a view the page leaves alone does: its lighting
 * histories converged, nothing loading, its shadows at the detail they ask, its exposure brought to
 * its target by the meter's own jump at each image drawn (`settleExposure`). Held at two frames running: the answers of
 * the first, landed after it, may ask the view drawn again, which the second says (#1573). Returns the frames and
 * seconds it took. Past `holdFrames` or `holdSeconds`, refused by name with the reason the view was
 * still drawn for (`drawnBecause`): coarse shadows as `REFERENCE_SHADOWS_REDUCED`, any other as
 * `REFERENCE_NOT_HELD`.
 */
async function holdView(mode: ExactMode, inputs: ReferenceInputs, stand: ReferenceStand) {
  const started = inputs.now()
  // The clock as last read: the waits for the readbacks read none of their own.
  let frames = 1,
    now = started,
    stood = false
  const clock = () => (now = inputs.now())
  const bound = {
    endsAt: started + mode.holdSeconds * 1000,
    late: () => holdLate(mode, inputs, started, frames),
  }
  for (; ; frames++) {
    stand.settleExposure()
    inputs.render()
    await landedWithin(stand, bound, now)
    const metrics = inputs.metrics()
    const stands = held(metrics)
    const done = stands && stood
    stood = stands
    if (done || bounded(mode, clock, started, frames)) {
      const bias = metrics.shadowResolutionBias ?? 0
      if (bias) throw shadowsReduced(bias)
      const seconds = (clock() - started) / 1000
      if (done) return { frames, seconds }
      const reason = metrics.drawnBecause ?? metrics.frameVerdict ?? null
      throw new EngineError(
        'REFERENCE_NOT_HELD',
        `The view did not hold its image within ${frames} frames and ${seconds.toFixed(1)} s, still drawn for ${reason}: no reference is drawn`,
        { frames, seconds, reason, verdict: metrics.frameVerdict ?? null },
      )
    }
    await inputs.settle()
    await landedWithin(stand, bound, now)
  }
}

/**
 * Draws one sample: frames until one draws a new image (`NEW_IMAGE`) — a frame held on an answer
 * the device owes draws none, and is waited for, never counted —, within the hold's bounds, past
 * which the capture is refused by name (`REFERENCE_SAMPLE_NOT_DRAWN`). An image withheld from the
 * screen, a load blocking on slow streaming, was drawn all the same and its light summed: the view
 * no longer holds, refused by name (`REFERENCE_NOT_HELD`), never drawn again at the same offset.
 * Returns that frame's metrics.
 */
async function drawSample(
  mode: ExactMode,
  inputs: ReferenceInputs,
  stand: ReferenceStand,
  sample: number,
  bound: Bound,
) {
  const started = inputs.now()
  let now = started
  const clock = () => (now = inputs.now())
  for (let frames = 1; ; frames++) {
    inputs.render()
    await landedWithin(stand, bound, now)
    const metrics = inputs.metrics()
    if (NEW_IMAGE.has(metrics.frameVerdict)) return metrics
    if (metrics.frameVerdict === 'withheld') throw withheld(sample)
    if (bounded(mode, clock, started, frames))
      throw new EngineError(
        'REFERENCE_SAMPLE_NOT_DRAWN',
        `Sample ${sample} drew no image within ${frames} frames: no reference is drawn`,
        { sample, frames, verdict: metrics.frameVerdict ?? null },
      )
    await inputs.settle()
    await landedWithin(stand, bound, now)
  }
}

/** Sample `sample`'s image was withheld from the screen, a load blocking: its light is summed, the
 *  view no longer holds. */
const withheld = (sample: number) =>
  new EngineError(
    'REFERENCE_NOT_HELD',
    `Sample ${sample} was withheld from the screen, a load blocking on slow streaming: no reference is drawn`,
    { sample, reason: null, verdict: 'withheld' },
  )

/** The samples ran past their bound (`ExactMode.samplesSeconds`) before sample `sample`. */
const samplesSlow = (sample: number, seconds: number, bound: number) =>
  new EngineError(
    'REFERENCE_SAMPLE_NOT_DRAWN',
    `Sample ${sample} was not drawn within the samples' ${bound} s (${seconds.toFixed(1)} s gone): no reference is drawn`,
    { sample, seconds, bound },
  )

/** The canvas changed size while the reference was drawn: its samples are of two images. */
const resized = (details: Record<string, number>) =>
  new EngineError(
    'REFERENCE_CANVAS_RESIZED',
    'The canvas changed size while the reference was drawn: no reference is drawn',
    details,
  )

/** Draws the `mode.samples` samples of a held view of `width × height`, each a new image of the
 *  still view at its offset (`ReferenceStand.sample`), their light summed by the frame
 *  (`ViewOverrides.mean`): the image the last one shows, read back, is the reference. */
async function drawSamples(
  mode: ExactMode,
  inputs: ReferenceInputs,
  stand: ReferenceStand,
  [width, height]: number[],
) {
  await stand.beginSamples()
  const started = inputs.now(),
    endsAt = started + mode.samplesSeconds * 1000
  for (const [sample, offset] of sampleOffsets(mode.factor).entries()) {
    const seconds = (inputs.now() - started) / 1000
    if (seconds >= mode.samplesSeconds) throw samplesSlow(sample, seconds, mode.samplesSeconds)
    stand.sample(offset)
    const metrics = await drawSample(mode, inputs, stand, sample, {
      endsAt,
      late: () => samplesSlow(sample, (inputs.now() - started) / 1000, mode.samplesSeconds),
    })
    stand.sampleDrawn()
    if (metrics.shadowResolutionBias) throw shadowsReduced(metrics.shadowResolutionBias)
    const [sampleWidth, sampleHeight] = sizeOf(metrics)
    if (sampleWidth !== width || sampleHeight !== height)
      throw resized({ width: sampleWidth, height: sampleHeight })
  }
  const rgba = await inputs.read()
  if (rgba.length !== width * height * 4) throw resized({ bytes: rgba.length })
  return rgba
}

/** The size the page asked of a reference image (`capture.buffer`). */
export type ReferenceSize = { width: number; height: number }

/** A reference is drawn at the canvas's size: another size asked is refused before any sample. */
const sizeRefused = ([width, height]: number[], asked: ReferenceSize) =>
  new EngineError(
    'CAPTURE_SIZE',
    'In reference mode a capture is the canvas’s size: ask the size of the canvas’s drawing buffer',
    { drawn: [width, height], asked: [asked.width, asked.height] },
  )

/** One capture of the session at a time: another one asked while the reference draws. */
const captureBusy = () =>
  new EngineError(
    'REFERENCE_CAPTURE_BUSY',
    'A reference capture is drawn already: one capture of the session at a time',
  )

/** `take`, a capture of the session drawn aside, refused by name while the reference `capture`
 *  draws: its frames are the reference's own. */
export const refusedWhileDrawing = <T>(
  capture: { busy(): boolean },
  take: () => Promise<T>,
): Promise<T> => (capture.busy() ? Promise.reject(captureBusy()) : take())

/**
 * The reference image, drawn as whole frames of the main view (`referenceMode.ts`): the view held on
 * its converged image, the world's clock standing (`holdView`), then `mode.samples` new images of the
 * still view, each drawn with a sub-pixel jitter of its render matrices (`sampleOffsets`), their
 * light summed in the frame before the display (`ViewOverrides.mean`), which the last one draws on
 * the mean: its image, read back, is the reference. The lighting's histories are not reset between
 * samples, the exposure the hold settled is kept, the noise turns one image a sample. Refused by
 * name where the device cannot hold the mean (`REFERENCE_TOO_LARGE`), while the view does not hold
 * (`REFERENCE_NOT_HELD`; `reason: 'targetsAwaited'` where an image is drawn below render scale 1 while 1 is asked,
 * its targets at 1 not granted yet, at the samples' start or at a sample), while the shadows draw coarser than they ask (`REFERENCE_SHADOWS_REDUCED`),
 * while a planar mirror is in view (`REFERENCE_PLANAR_MIRROR`), for an image sample drawn with the
 * temporal antialiasing on or a render scale other than 1, while the samples draw or from their start on (`REFERENCE_SETTINGS_CHANGED`), when a
 * sample draws no image or the samples run past `mode.samplesSeconds` (`REFERENCE_SAMPLE_NOT_DRAWN`),
 * when the canvas changes size (`REFERENCE_CANVAS_RESIZED`), while another capture of the session runs (`REFERENCE_CAPTURE_BUSY`), and
 * where `asked` is not the size the view holds, before any sample (`CAPTURE_SIZE`). Records what it
 * drew (`ExactMode.last`).
 */
export function referenceCapture({ mode, keep }: ExactModeKeep, inputs: ReferenceInputs) {
  let running = false
  const capture = async (asked?: ReferenceSize) => {
    if (running) throw captureBusy()
    // Busy once the view stands: a stand refused leaves no capture running.
    const stand = inputs.stand()
    running = true
    try {
      const hold = await holdView(mode, inputs, stand)
      const [width, height] = sizeOf(inputs.metrics())
      if (asked && (asked.width !== width || asked.height !== height))
        throw sizeRefused([width, height], asked)
      const image = await drawSamples(mode, inputs, stand, [width, height])
      keep({ holdFrames: hold.frames, holdSeconds: hold.seconds, width, height })
      return image
    } finally {
      stand.release()
      running = false
    }
  }
  return Object.assign(capture, {
    /** Whether a capture runs now: the session's other captures are refused meanwhile. */
    busy: () => running,
  })
}
