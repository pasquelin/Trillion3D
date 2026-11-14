import type { GpuTimingSample } from './types.ts'
import type { TimingImage, TimingPart, TimingResources } from './encoder.ts'
import { gpuCapsOf } from '../../../gpu/core/gpuCaps.ts'
import { createSampleEmitter } from './sample.ts'
import { createSlotMemory } from './slotMemory.ts'
import { createTimeline, type Timeline } from './timeline.ts'
import { QUERY_SET_SIZE } from './querySetSize.ts'
import { NEVER } from './cadence.ts'

/** What the timing remembers from one image to the next: the three pieces of `createGpuTiming`
 *  (admission, readback, statistics) read and write it, none keeps a copy of its own. */
export type TimingState = {
  /** The session's handle, its encoders made through its raw door (`rawEncoder`): the hook that
   *  times the work outside the images never sees them. */
  device: GPUDevice
  /** Images between two samples at the engine's own cadence — the dynamic resolution's, which
   *  alone consumes them (`readerOnly` false) —, read at each image's first submission so a caller
   *  may change it: `NEVER` when the engine needs none. */
  own: () => number
  /** Images between two samples the readers ask (`./cadence.ts`): `NEVER` with none. Sampled for
   *  them alone only where they ask fewer than the engine's own (`readerOnly`). */
  asked: () => number
  /** The smaller of the two: `NEVER` closed, and nothing is sampled nor counted. */
  every: () => number
  apart: () => boolean
  /** Whether the timer's samples are work between the main images — the work outside the images
   *  (`./outside.ts`), a view drawn beside the main one —: their spans are told to the timeline
   *  (`Timeline.between`), never read as an image's idle, and no image after a sampled one is
   *  sampled for it (no neighbour). */
  between: boolean
  /** Whether that work is the work outside the images (`./outside.ts`), not a view's image: the
   *  device's own time beside the main image, which a gap before a chained image keeps
   *  (`Timeline.own`). */
  outside: boolean
  /** The round image `frame` opens in: the session's frame counter (`WebgpuTimingState.round`),
   *  its sample's frame row found by and it is pending under; `frame` itself by default. */
  round: (frame: number) => number
  /** Whether a reader of the timer's grid is open (`summarizeTimestamps`): only then is it found. */
  grid: () => boolean
  emit: ReturnType<typeof createSampleEmitter>
  enabled: boolean
  disposed: boolean
  /** The last image sampled at the engine's own cadence (`own`); for the work outside the images,
   *  its last round admitted. */
  lastFrame: number
  /** The last image sampled for the readers alone at their cadence (`asked`). */
  readerFrame: number
  /** The rounds of the images opened for a sample whose sample has not come back nor been given
   *  up (`oldestPending`): the readbacks in flight and the image open, a few. */
  pending: number[]
  resources: TimingResources | undefined
  /** `before`: its cadence's last image as the image found it (`dropActive` with `unused`
   *  restores it). */
  active:
    | (TimingImage & { frame: number; before: number; parts: Map<GPUCommandEncoder, TimingPart> })
    | undefined
  /** Held once every image read back so far is read (`closeImage.ts`). */
  reading: Promise<void>
  tally: {
    sampledFrames: number
    completedSamples: number
    droppedSamples: number
    invalidSamples: number
    /** Timestamp pairs no pass of the image wrote (a pass the driver skipped), over all images read. */
    unwrittenPairs: number
  }
  skippedFrames: {
    unsupported: number
    interval: number
    busy: number
    disposed: number
    /** Frames held on an answer still in flight (a pipeline compiling, a target not granted): nothing was drawn, so no image was there to time (`holdWebgpuFrame`). */
    answering: number
    /** Images that needed more timestamps than the timer can have (`MAX_QUERIES`), or whose growth the device refused. */
    overflow: number
  }
  /** Each image's span on the device timeline, for the idle before the next: one per session,
   *  shared by every timer of it. */
  timeline: Timeline
  /** What each timestamp slot held at the last image read, to tell a pass the driver skipped. */
  slots: ReturnType<typeof createSlotMemory>
}

/** What a timer is made with beyond its device (`createGpuTiming`). */
export type TimingOptions = {
  /** Images between two samples at the engine's own cadence (`TimingState.own`); a function is
   *  read at each image's first submission, so a caller may change it. */
  sampleEveryFrames?: number | (() => number)
  /** The readers' cadence (`TimingState.asked`): none by default. */
  readers?: () => number
  onSample: (sample: GpuTimingSample) => void
  apart?: () => boolean
  /** The timeline it shares (`createTimeline`): its own by default. */
  timeline?: Timeline
  /** Work between the main images (`TimingState.between`): no neighbour, its spans told to the
   *  timeline. */
  between?: boolean
  /** That work is the work outside the images (`TimingState.outside`). */
  outside?: boolean
  grid?: () => boolean
  /** The round an image opens in (`TimingState.round`). */
  round?: (frame: number) => number
}

const never = () => false
const nobody = () => NEVER
const itself = (frame: number) => frame

export function createTimingState(device: GPUDevice, options: TimingOptions): TimingState {
  const engine = options.sampleEveryFrames,
    asked = options.readers ?? nobody
  const own = () =>
    Math.max(1, Math.floor((typeof engine === 'function' ? engine() : engine) ?? 60))
  return {
    device,
    own,
    asked,
    every: () => Math.min(own(), asked()),
    apart: options.apart ?? never,
    between: !!options.between,
    outside: !!options.outside,
    round: options.round ?? itself,
    grid: options.grid ?? never,
    emit: createSampleEmitter(options.onSample),
    enabled: gpuCapsOf(device).timestamp,
    disposed: false,
    lastFrame: -Infinity,
    readerFrame: -Infinity,
    pending: [],
    resources: undefined,
    active: undefined,
    reading: Promise.resolve(),
    tally: {
      sampledFrames: 0,
      completedSamples: 0,
      droppedSamples: 0,
      invalidSamples: 0,
      unwrittenPairs: 0,
    },
    skippedFrames: { unsupported: 0, interval: 0, busy: 0, disposed: 0, answering: 0, overflow: 0 },
    timeline: options.timeline ?? createTimeline(),
    slots: createSlotMemory(QUERY_SET_SIZE),
  }
}

/** The image of round `round`, opened for a sample, came back or was given up: no more pending.
 *  Nothing is made: the last round takes its place. */
export function settle(state: TimingState, round: number) {
  const { pending } = state,
    at = pending.indexOf(round)
  if (at < 0) return
  pending[at] = pending[pending.length - 1]
  pending.pop()
}

/** The oldest round whose sample is still in flight, `Infinity` with none. */
export function oldestPending(state: TimingState) {
  let oldest = Infinity
  for (const round of state.pending) if (round < oldest) oldest = round
  return oldest
}

/** The timer's resources destroyed: no readback in flight lands, none is pending any more. Its
 *  query sets and resolve buffer go through `free` (destroyed at once by default), which a timer
 *  whose sets an encoder not yet submitted may still name hands to the engine's retire list. */
export function destroyTimingResources(
  state: TimingState,
  free: (resource: GPUQuerySet | GPUBuffer) => void = (resource) => resource.destroy(),
) {
  const { resources } = state
  state.pending.length = 0
  state.resources = undefined
  if (!resources) return
  for (const set of resources.sets) free(set)
  free(resources.resolve)
  resources.alive = false
  resources.readbacks.destroy()
  resources.readerReadbacks?.destroy()
}

/** The readbacks of the images sampled at the engine's own cadence, or for the readers alone
 *  (`readerOnly`): two rings, so a reader never takes one the engine's next image needs. */
export const readbacksOf = (state: TimingState, readerOnly: boolean) =>
  readerOnly ? state.resources?.readerReadbacks : state.resources?.readbacks

/** The last image of a cadence moved to `frame`: the readers' (`readerOnly`), or the engine's. */
export function setLast(state: TimingState, readerOnly: boolean, frame: number) {
  if (readerOnly) state.readerFrame = frame
  else state.lastFrame = frame
}
