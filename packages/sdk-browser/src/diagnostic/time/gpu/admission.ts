import {
  READBACKS,
  createTimingQueries,
  instrumentTimingEncoder,
  type TimedRead,
  type TimingPart,
} from './encoder.ts'
import { timingReadbacks } from './closeImage.ts'
import { failedSample } from './sample.ts'
import {
  destroyTimingResources,
  readbacksOf,
  setLast,
  settle,
  type TimingState,
} from './timingState.ts'
import { NEVER } from './cadence.ts'
import { QUERY_SET_SIZE } from './querySetSize.ts'
import { rawEncoder } from '../../../gpu/core/sessionHandle.ts'

/** The encoder of one submission of image `frame`: the device's own when the image is not sampled
 *  (closed, disposed, unsupported, off the cadence, readbacks busy), the instrumented one when it
 *  is: every submission of a sampled image is a part, however many the image has. Opens the image
 *  on its first submission. The encoder is made through the session's raw door (`rawEncoder`): the
 *  hook that times the work outside the images never sees it. */
export function createTimedEncoder(
  state: TimingState,
  frame: number,
  label?: string,
): GPUCommandEncoder {
  const encoder = rawEncoder(state.device, { label })
  // Closed: no reader asks and the engine needs none; nothing is counted.
  if (state.every() === NEVER) return encoder
  if (state.disposed) {
    state.skippedFrames.disposed++
    return encoder
  }
  if (!state.enabled) {
    state.skippedFrames.unsupported++
    return encoder
  }
  // A frame left open never got its closing submission; it is dropped rather than mixed into this one.
  if (state.active && state.active.frame !== frame) dropActive(state)
  if (!state.active && !openImage(state, frame)) return encoder
  const image = state.active!
  const part: TimingPart = { at: [], names: [], order: -1, resolved: false }
  const wrapper = instrumentTimingEncoder(encoder, part, image, state.resources!, state.device)
  image.parts.set(wrapper, part)
  return wrapper
}

/** What a cadence says of an image (`verdictOf`). */
const CADENCE = 0,
  SECOND = 1,
  INTERVAL = 2,
  BUSY = 3

/** What the cadence of `every` images says of image `frame`, the readers' (`readerOnly`) or the
 *  engine's: sampled `every` past its last image, or right after it (`SECOND`, its neighbour: the
 *  device idle between two images is only read between neighbours; a timer of the work between
 *  the main images has none), while its own readbacks allow — a cadence of every image, or a
 *  neighbour, as many at once as there are, else one. The readers' last image is the last either
 *  cadence sampled: the engine's samples are theirs too. */
function verdictOf(state: TimingState, readerOnly: boolean, frame: number, every: number) {
  if (every === NEVER) return INTERVAL
  const last = readerOnly ? Math.max(state.lastFrame, state.readerFrame) : state.lastFrame
  // eslint-disable-next-line no-restricted-syntax -- the GPU timing's session frames, no view's image
  const second = !state.between && frame === last + 1
  if (!second && frame - last < every) return INTERVAL
  const held = readbacksOf(state, readerOnly)?.held() ?? 0
  if (held >= (second || every <= 1 ? READBACKS : 1)) return BUSY
  return second ? SECOND : CADENCE
}

/** Starts sampling image `frame` when a cadence and its readbacks allow it: the engine's own first
 *  (`TimingState.own`), exactly as with no reader — its last image, its readbacks —; else, where
 *  the readers ask fewer images between two samples (`asked`), theirs, on readbacks of their own,
 *  the sample theirs alone (`readerOnly`): a reader never takes a sample, nor a readback, the
 *  engine's next image would have had. */
function openImage(state: TimingState, frame: number) {
  const own = state.own(),
    asked = state.asked()
  let readerOnly = false,
    verdict = verdictOf(state, false, frame, own)
  if (verdict >= INTERVAL && asked < own) {
    readerOnly = true
    verdict = verdictOf(state, true, frame, asked)
  }
  if (verdict === INTERVAL) {
    state.skippedFrames.interval++
    return false
  }
  if (verdict === BUSY) {
    state.tally.droppedSamples++
    state.skippedFrames.busy++
    return false
  }
  return startImage(state, frame, readerOnly, verdict === SECOND)
}

/** Image `frame` opened for a sample, on the readbacks of its cadence (`readbacksOf`). A buffer
 *  free that the device does not make, or cannot map, for the engine's cadence: no image is ever
 *  read back; for the readers' alone, that image is not sampled. */
function startImage(state: TimingState, frame: number, readerOnly: boolean, second: boolean) {
  const round = state.round(frame)
  const tag: TimedRead = { frame, round, readerOnly, entries: [], used: 0, metadata: {} }
  let read: GPUBuffer | undefined
  try {
    const resources = (state.resources ??= {
      ...createTimingQueries(state.device, QUERY_SET_SIZE),
      readbacks: timingReadbacks(state, QUERY_SET_SIZE * 8),
    })
    if (readerOnly) resources.readerReadbacks ??= timingReadbacks(state, QUERY_SET_SIZE * 8)
    read = readbacksOf(state, readerOnly)!.take(tag, resources.capacity * 8)
    if (!read && !readerOnly) throw new Error('GPU_TIMING_READBACK_REFUSED')
  } catch (error) {
    state.enabled = false
    destroyTimingResources(state)
    state.emit(failedSample(frame, String(error), round))
    return false
  }
  if (!read) {
    state.tally.droppedSamples++
    state.skippedFrames.busy++
    return false
  }
  state.active = {
    apart: state.apart(),
    frame,
    before: readerOnly ? state.readerFrame : state.lastFrame,
    parts: new Map(),
    cursor: 0,
    finished: 0,
    read,
    limit: read.size / 8,
    tag,
  }
  if (!second) setLast(state, readerOnly, frame)
  state.tally.sampledFrames++
  state.pending.push(round)
  return true
}

/** The engine's readbacks submitted and not yet read: what its ring holds, less the open image's. */
export const readsInFlight = (state: TimingState) =>
  (state.resources?.readbacks.held() ?? 0) - (state.active && !state.active.tag.readerOnly ? 1 : 0)

/** The open image is dropped, its readback given back unread, the buffers it grew given up. With `unused`, the image was opened for nothing
 *  (it had nothing to submit): it leaves no trace, its cadence and the dropped samples as they were. */
export function dropActive(state: TimingState, unused = false) {
  if (!state.active) return
  const { before, tag } = state.active
  state.active.closed = true
  readbacksOf(state, tag.readerOnly)?.dropped(state.active.read)
  state.active = undefined
  settle(state, tag.round)
  if (unused) {
    state.tally.sampledFrames--
    setLast(state, tag.readerOnly, before)
    return
  }
  // The image gave no time: the next one is asked for it, not the cadence's next.
  setLast(state, tag.readerOnly, -Infinity)
  state.tally.droppedSamples++
}
