// The bench's frames: each one played by the scenario, drawn by the page's own loop at a clock the
// bench sets (120 Hz, whatever the GPU takes), and given a window of its own — from its start to the
// next frame's, the GPU idle at both ends — in which everything it set off is counted: its passes,
// timed on the GPU, a command buffer the engine submitted late, the main thread's busy time.
import { performance as loop, type EventLoopUtilization } from 'node:perf_hooks'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { TimeHandle, TimeWindow } from '../../../packages/sdk-core/src/diagnostic/frameTime.ts'
import { READER_EVERY } from '../../../packages/sdk-browser/src/diagnostic/time/gpu/cadence.ts'
import type { BenchGpu, Counts } from '../machine/device.ts'
import type { BenchBrowser } from '../page/dom.ts'
import type { FrameGpu } from '../passes/passSpans.ts'
import { watchedOf } from '../page/watched.ts'
import { answerActivity, settleAnswers } from '../../kit/answers.ts'
import { settleDevice } from '../machine/deviceAnswers.ts'
import { fixedStep, settleBefore, standWorld } from './stand.ts'
import { engineNumbers, imageNumber, sampleOf, type EngineSample } from './imageNumbers.ts'
import { createLoadingTracker } from './loadingTracker.ts'
import { PAUSE_MS } from '../../../packages/sdk-browser/src/frame/refreshClock.ts'

/** The display interval the bench's clock advances by, ms: a 120 Hz display. */
export const REFRESH_MS = 1000 / 120

/**
 * One frame as the bench saw it. `drawn`: the world drew an image in it. `gpu`: its passes timed on
 * the GPU and their union (`../passes/passTimer.ts`). `cpuMs`: the main thread's busy time over the window —
 * the image, and any long task after it. `wallMs`: the window's length. `loopMs`: from the frame's
 * start to its image. `frame`: the engine's number of the image it drew (`FrameMetrics.frame`),
 * `null` for a frame held or with none. `engine…`: the engine's own numbers of that image, read from
 * its frame time instrument (`world.diagnostic.time`) by its number: its GPU time `null` where its
 * sample had not landed by the read. `sample`: the last image the engine's timer sampled, its
 * passes and the device's idle before it (`EngineSample`).
 */
export type FrameRecord = {
  drawn: boolean
  frame: number | null
  gpu: FrameGpu | null
  cpuMs: number
  wallMs: number
  loopMs: number
  counts: Counts
  engineCpuMs: number | null
  engineGpuMs: number | null
  sample: EngineSample | null
  /** The watched engine counters at the frame's image (`../page/watched.ts`). */
  counters: Record<string, number>
  /** The answer the frame was held empty on (`FrameMetrics.heldOn`), `null` drawn or held still. */
  heldOn: string | null
  /** The labels of the programs (pipelines) the engine asked the device in the frame's window. */
  programs: string[]
}

/** The frames of a `runFrames` call, and the engine's frame time window over them: `null` when
 *  the caller read its own reader. */
type FrameRun = FrameRecord[] & { time: TimeWindow | null }

/** The parts of a bench run the frames use. `between`: what a measured segment does between two
 *  frames, before the next one's window opens, where no frame counts its cost (`watchGpu`). */
export type FrameRig = {
  browser: BenchBrowser
  gpu: BenchGpu
  world: World
  between?: () => void
}

/** The clock and frame number the frames run on, carried from one call to the next. A `frozen` clock gives the page the same
 *  timestamp at every frame: the world's time stands still while its pages load, so that a play starts the animations, the
 *  clip and the exposure from the same instant whatever the loading took. */
export const createClock = () => ({ time: 1000, frame: 0, frozen: false, step: REFRESH_MS })
export type BenchClock = ReturnType<typeof createClock>

/** Moves the clock on by its step — a display interval unless a scenario sets another, ms —, unless it is frozen; the frame number counts either way. */
export function tickClock(clock: BenchClock) {
  if (!clock.frozen) clock.time += clock.step
  clock.frame++
}

/** Every so many images of a loading, the bench prints its counters: a loading that never ends shows what still moves. */
const LOADING_REPORT_IMAGES = 120
/** The images in a row with nothing arriving that end the loading. */
const LOADING_QUIET_IMAGES = 60

/** After so long the texture tiles still arriving no longer hold the loading: the geometry alone
 *  does. A deterministic play counts it in images — about those 30 s draw at the bench's display —,
 *  so its loading ends at the same image whatever the machine's speed (#1598). */
const LOADING_TEXTURES_MS = 30_000
const LOADING_TEXTURES_IMAGES = 720

/** The page's answers as a frame waits for them (`settleBefore`). */
const PAGE = {
  settle: (whole: boolean) => settleAnswers(undefined, whole),
  activity: answerActivity,
}

/**
 * Draws frames at a frozen clock until the loading is over (`createLoadingTracker`; past `LOADING_TEXTURES_MS` the texture tiles no longer count, said with their
 * rate), `timeoutMs` at most, then thaws the clock: the world's time starts at zero for the play, the same after every loading. Throws when the geometry pages keep
 * arriving past the time. One reader of the engine's frame time stays open across the frames, never one a frame.
 */
export async function settleLoading(rig: FrameRig, clock: BenchClock, timeoutMs: number) {
  const tracker = createLoadingTracker(LOADING_QUIET_IMAGES)
  const start = performance.now()
  let over = false,
    images = 0,
    texturesIgnored = false,
    tilesAtGrace = 0,
    imageAtGrace = 0
  const time = await rig.world.diagnostic.time.open({ every: READER_EVERY })
  const off = rig.world.onFrame(({ metrics }) => {
    over = tracker.push(metrics as unknown as Record<string, unknown>, texturesIgnored)
  })
  try {
    while (!over) {
      if (performance.now() - start > timeoutMs)
        throw new Error(
          `BENCH_LOADING: pages still arriving after ${(timeoutMs / 1000).toFixed(0)} s (${tracker.last})`,
        )
      const graced = fixedStep()
        ? images >= LOADING_TEXTURES_IMAGES
        : performance.now() - start > LOADING_TEXTURES_MS
      if (!texturesIgnored && graced) {
        texturesIgnored = true
        tilesAtGrace = tracker.tiles
        imageAtGrace = images
      }
      await runFrames(rig, clock, 1, undefined, time)
      if (++images % LOADING_REPORT_IMAGES === 0)
        console.error(`[bench] loading, image ${images}: ${tracker.last}`)
    }
    if (texturesIgnored) {
      const tiles = tracker.tiles - tilesAtGrace
      console.error(
        `[bench] loading over on the geometry; texture tiles still arriving: ${tiles} in ${images - imageAtGrace} images`,
      )
    }
  } finally {
    off()
    time.close()
    clock.frozen = false
  }
}

/** BENCH_FED: two frames in flight, so the GPU is fed while the main thread encodes the next, as a page's loop feeds it. */
export const FED = Boolean(process.env.BENCH_FED)
/** The frames a fed run lets be outstanding at once. */
const IN_FLIGHT_FRAMES = 2

const turn = () => new Promise((done) => setImmediate(done))

/** The display frames a deterministic play gives one image at most (`drawFrame`, `PAUSE_MS`). */
export const LEFT_OUT_MOST = ceilDiv(PAUSE_MS, REFRESH_MS) + 1
/** Gives the page the display frame at the clock's time and waits for its image — the loop may
 *  draw once a promise it waits on settles —, on a deterministic play while the answers its draw
 *  waits on move (`settleBefore`). A deterministic play's frame is one image, one step of its
 *  world: a display frame its loop leaves out — the engine's pace, its cap (`skipsWebgpuFrame`) —
 *  lives none, so the next is given, the clock on, until the image is drawn, `LEFT_OUT_MOST` at
 *  most, none at a standing clock (#1598). A timed play keeps what its loop leaves out. */
async function drawFrame(rig: FrameRig, clock: BenchClock, image: { drew: boolean }) {
  const { answers } = rig.gpu
  const moved = async () => {
    const before = answerActivity() + (answers.asked?.() ?? 0)
    await settleBefore(answers, true, PAGE, settleDevice)
    return answerActivity() + (answers.asked?.() ?? 0) !== before
  }
  for (let given = 1; ; given++) {
    rig.browser.frame(clock.time)
    for (let wait = 0; !image.drew && wait < 64; wait++) await turn()
    while (!image.drew && fixedStep() && (await moved()))
      for (let wait = 0; !image.drew && wait < 64; wait++) await turn()
    if (image.drew || !fixedStep() || FED || clock.frozen || given >= LEFT_OUT_MOST) return
    tickClock(clock)
  }
}

/** Draws `count` frames, `before(i)` playing the scenario's input ahead of the `i`-th. Yields to the
 *  event loop between frames, so the engine's readbacks and workers answer as in a page. The
 *  engine's frame time is read by the caller's reader `time` when given, kept open across its
 *  calls; else by one of the call's own, a segment's, read at its end once its samples landed. */
export async function runFrames(
  rig: FrameRig,
  clock: BenchClock,
  count: number,
  before: (i: number) => void = () => {},
  time?: TimeHandle,
) {
  const records = [] as unknown as FrameRun
  /** Whether the world drew in the frame under way, when, and the engine's timing sample of its
   *  last image: its `onFrame` writes them. */
  const image = {
    drew: false,
    at: 0,
    frame: null as number | null,
    sample: null as EngineSample | null,
    counters: {} as Record<string, number>,
    heldOn: null as string | null,
  }
  // The engine's frame time, read at the end: the GPU is timed for a reader alone.
  const own = time ? null : await rig.world.diagnostic.time.open({ every: READER_EVERY })
  records.time = null
  const off = rig.world.onFrame(({ metrics }) => {
    image.drew = true
    image.at = performance.now()
    image.frame = imageNumber(metrics)
    image.sample = sampleOf(metrics)
    image.counters = watchedOf(metrics as unknown as Record<string, unknown>)
    image.heldOn = metrics.heldOn ?? null
  })
  const device = rig.gpu.held.device!
  let open: { record: FrameRecord; start: number; elu: EventLoopUtilization } | null = null
  /** The frames of a fed run encoded and submitted, their GPU work not yet read back. */
  const flying: Promise<void>[] = []
  /** Ends the open window: its GPU work done, its main thread's time read, its passes read back. */
  const close = async () => {
    if (!open) return
    const { record, start, elu } = open
    open = null
    record.counts = rig.gpu.take()
    record.programs = rig.gpu.takeAsked()
    if (FED) {
      // The main thread's time is the frame's own, read now; the GPU's and the timer's come when its work is done, while the next frame encodes.
      record.cpuMs = loop.eventLoopUtilization(elu).active
      const handle = rig.gpu.timer.close()
      flying.push(
        Promise.all([device.queue.onSubmittedWorkDone(), handle]).then(([, gpu]) => {
          record.gpu = gpu
          record.wallMs = performance.now() - start
        }),
      )
      return
    }
    // The timer's read back queues behind the frame's work: both done in one wait.
    ;[, record.gpu] = await Promise.all([device.queue.onSubmittedWorkDone(), rig.gpu.timer.close()])
    record.cpuMs = loop.eventLoopUtilization(elu).active
    record.wallMs = performance.now() - start
  }
  try {
    await device.queue.onSubmittedWorkDone()
    rig.gpu.take() // what came before the first frame is no frame's
    rig.gpu.takeAsked()
    for (let i = 0; i < count; i++) {
      // A fed run waits only when its frames in flight are all outstanding; the frame just encoded was closed at the end of its turn.
      if (FED) while (flying.length >= IN_FLIGHT_FRAMES) await flying.shift()
      else await close()
      // The files the frames before asked and the workers' answers land before the next begins
      // (`settleAnswers`); on a deterministic play, the device's too — programs compiled aside,
      // maps —, in rounds until none asks more (`settleBefore`): the same frame, the same answers,
      // and their work counts in no frame's window. A fed run lets its frames in flight overlap.
      await settleBefore(rig.gpu.answers, fixedStep() && !FED, PAGE, settleDevice)
      // A world on a fixed time step stands while the bench's clock does (`standWorld`).
      if (fixedStep()) standWorld(rig.world, clock.frozen)
      const record: FrameRecord = {
        drawn: false,
        frame: null,
        gpu: null,
        cpuMs: Number.NaN,
        wallMs: Number.NaN,
        loopMs: Number.NaN,
        counts: rig.gpu.counts,
        engineCpuMs: null,
        engineGpuMs: null,
        sample: null,
        counters: {},
        heldOn: null,
        programs: [],
      }
      rig.between?.()
      rig.gpu.timer.open(device)
      const start = performance.now()
      open = { record, start, elu: loop.eventLoopUtilization() }
      before(i)
      image.drew = false
      await drawFrame(rig, clock, image)
      record.drawn = image.drew
      record.frame = image.drew ? image.frame : null
      record.loopMs = (image.drew ? image.at : performance.now()) - start
      record.sample = image.sample
      record.counters = image.drew ? image.counters : {}
      record.heldOn = image.drew ? image.heldOn : null
      records.push(record)
      // A frame held empty waits for the device: a browser calls the next frame a display period
      // after this one began, so a short wait holds a few frames, never a whole segment.
      if (record.heldOn !== null)
        await new Promise((done) => setTimeout(done, start + clock.step - performance.now()))
      tickClock(clock)
      await turn()
      if (FED) await close()
    }
    await close()
    await Promise.all(flying)
    if (own) {
      // Every sample landed: the read holds every frame but the last, whose interval is to come.
      await own.flush()
      records.time = own.read()
    }
  } finally {
    off()
    own?.close()
  }
  engineNumbers(records, records.time)
  return records
}
