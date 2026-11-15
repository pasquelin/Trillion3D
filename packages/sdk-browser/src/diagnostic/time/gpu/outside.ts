import {
  hookSession,
  rawEncoder,
  sendHeldWork,
  type SessionHook,
} from '../../../gpu/core/sessionHandle.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import {
  createTimingQueries,
  withTimestamps,
  wrapEncoder,
  type TimedRead,
  type TimingResources,
} from './encoder.ts'
import { timingReadbacks } from './closeImage.ts'
import { emptySample, failedSample } from './sample.ts'
import { QUERY_SET_SIZE } from './querySetSize.ts'
import {
  createTimingState,
  destroyTimingResources,
  type TimingOptions,
  type TimingState,
} from './timingState.ts'
import { NEVER } from './cadence.ts'

/**
 * THE WORK OUTSIDE THE IMAGES: the command buffers a session submits beside its images — a geometry
 * page installed, a tree refit, a sky captured, a kernel of the distance fields — timed while a
 * reader of its world's frame time is open (`world.diagnostic.time`), each pass under its encoder's
 * label (`outsideEncoder`), on the `outside` stage, so the image's GPU time and this work are what
 * the device did. WebGPU times passes, nothing else: a buffer of copies alone reads no time, the
 * previous poses for one. One door per session: its handle's hook
 * (`../../../gpu/core/sessionHandle.ts`), set while such a reader is open, makes every encoder the
 * session asks for; the image path and the timers make theirs through the raw door and are never
 * timed as outside work. Closed, the hook is `null`: one test,
 * the device's own encoder, and no round runs. The timer is made at the first reader, never
 * before, and kept dormant between two.
 *
 * A round is one main frame, held or drawn: the session's frame counter moves on at each and the
 * round under way closes (`nextOutsideRound`). It is admitted at its opening alone, whatever work it
 * then brings: the session's cadence counted in main frames, held ones included, and a readback of
 * this timer's own free; refused, it refuses nothing else — the images are sampled at their own
 * cadence, and no sample the engine needs is ever this timer's. While it
 * is, each pass of an encoder the hook makes takes a pair of timestamps from a ring (`takePair`) and
 * holds it till its buffer is submitted; a round counts the passes SUBMITTED in it, whenever made,
 * resolves their pairs at once and reads them back, then frees them. An admitted round that
 * submitted none is a 0 sample with no readback, and one of copies alone no sample at all, as a
 * round not sampled, never a measured 0; one in which a pass found no free pair is given up (a
 * failed sample: `droppedSamples`), the rounds before it still read back given up too (`failPending`),
 * the ring let go and another made for the next (`letGo`). A pair
 * whose buffer never submits, or is submitted in a round not sampled, stays held, and the ring skips it. An encoder made while its round is
 * not admitted is the device's own, untimed wherever it is submitted; a pass opened then is untimed
 * too, and gives up the admitted round its buffer is submitted in. The last
 * reader closed, the round under way is dropped unread and the ring let go (`releaseOutside`).
 */

/** Timestamp pairs the timer holds: one query set. */
const PAIRS = QUERY_SET_SIZE / 2
/** A resolve's first timestamp: its offset in the resolve buffer a multiple of 256 bytes. */
const RESOLVE_ALIGN = 32
/** The key of a pass of a timed encoder that took no pair: no ring holds it (`heardSubmit`). */
const NO_PAIR = -1
/** The label of the work outside the images an encoder made with none carries. */
const UNLABELLED_OUTSIDE = 'Trillion3D unlabelled work outside the images'
/** The metadata of a round read back: one object, never one made per round. */
const NO_METADATA: Record<string, unknown> = Object.freeze({})

/** The ring of timestamp pairs (`OutsideTimer.pairs`) on the timer's query set, its bookkeeping
 *  made with the timer and emptied in place when the ring is let go (`letGo`). */
type Pairs = {
  /** 1 while the pair is held: from its pass's opening to the close of the sampled round it was
   *  submitted in, or till the ring is let go when no such round reads it. */
  held: Uint8Array
  /** The label of each pair's encoder. */
  names: string[]
  /** Where the next pair is looked for. */
  next: number
  /** The ring's number, moved on each time it is let go. */
  ring: number
  /** The buffers finished and not submitted yet: the pairs of their passes, each its ring's number
   *  × `PAIRS` + the pair. */
  finished: WeakMap<GPUCommandBuffer, number[]>
  /** The pairs submitted in the round under way, in the queue's order: `count` of them. */
  submitted: Int32Array
  /** The submission each of them is part of: the rank of its buffer's first pair. */
  parts: Int32Array
  count: number
}

/** A session's timer of its work outside the images, each round's sample filed under its round
 *  (the sample's `frame` and `round`). */
export type OutsideTimer = {
  state: TimingState
  /** The round under way: the session's frame counter it opened at (`WebgpuTimingState.round`). */
  round: number
  /** Whether the round under way is sampled, decided at its opening (`nextOutsideRound`). */
  admitted: boolean
  /** Whether every pass the round under way opened took a pair. */
  whole: boolean
  /** Whether the round under way submitted a buffer with no timed pass: copies alone, as a rule. */
  unread: boolean
  pairs: Pairs
  /** What the session's handle is hooked with while the work is timed. */
  hook: SessionHook
}

/** The timer of the work outside the images of the session whose handle is `device`, its hook
 *  not set yet (`timeOutside`), on the session's timeline. */
export function createOutsideTimer(
  device: GPUDevice,
  options: Pick<TimingOptions, 'onSample' | 'grid' | 'timeline'>,
): OutsideTimer {
  const timer: OutsideTimer = {
    state: createTimingState(device, { ...options, between: true }),
    round: Number.NaN,
    admitted: false,
    whole: true,
    unread: false,
    pairs: {
      held: new Uint8Array(PAIRS),
      names: new Array<string>(PAIRS).fill(UNLABELLED_OUTSIDE),
      next: 0,
      ring: 0,
      finished: new WeakMap(),
      submitted: new Int32Array(PAIRS),
      parts: new Int32Array(PAIRS),
      count: 0,
    },
    hook: {
      encoder: (descriptor) => outsideEncoder(timer, descriptor),
      submitted: (buffers) => heardSubmit(timer, buffers),
    },
  }
  return timer
}

/** The session whose handle is `device` times its work outside the images with `timer`, or no
 *  more (`null`): its handle's hook set or taken off. */
export const timeOutside = (device: GPUDevice, timer: OutsideTimer | null) =>
  hookSession(device, timer?.hook ?? null)

/** The next free pair of the ring, held from now on; -1 when every pair is held. */
function takePair(pairs: Pairs) {
  for (let k = 0; k < PAIRS; k++) {
    const pair = (pairs.next + k) % PAIRS
    if (pairs.held[pair]) continue
    pairs.held[pair] = 1
    pairs.next = (pair + 1) % PAIRS
    return pair
  }
  return -1
}

/** An encoder the session asks for, the device's own unless its round is admitted and not given up:
 *  then each of its passes is timed under its label (`timedPass`), and the buffer it finishes holds
 *  their pairs till it is submitted (`heardSubmit`). */
function outsideEncoder(timer: OutsideTimer, descriptor?: GPUCommandEncoderDescriptor) {
  const encoder = rawEncoder(timer.state.device, descriptor)
  if (!timer.admitted || !timer.whole) return encoder
  const label = descriptor?.label || UNLABELLED_OUTSIDE,
    keys: number[] = []
  return wrapEncoder(encoder, {
    beginRenderPass: (pass: GPURenderPassDescriptor) =>
      encoder.beginRenderPass(timedPass(timer, pass, label, keys)),
    beginComputePass: (pass: GPUComputePassDescriptor = {}) =>
      encoder.beginComputePass(timedPass(timer, pass, label, keys)),
    finish(done?: GPUCommandBufferDescriptor) {
      const buffer = encoder.finish(done)
      timer.pairs.finished.set(buffer, keys)
      return buffer
    },
  })
}

/** `descriptor` with both timestamps of the ring's next free pair, its key joining `keys`, while its
 *  round is admitted and not given up; as it is where it carries its own. Otherwise untimed, under
 *  `NO_PAIR`: a buffer read whole or not at all. A pass that finds no pair gives its round up
 *  (`whole`), the ring let go (`letGo`): the next round takes its pairs from another. */
function timedPass<D extends GPURenderPassDescriptor | GPUComputePassDescriptor>(
  timer: OutsideTimer,
  descriptor: D,
  label: string,
  keys: number[],
): D {
  if (descriptor.timestampWrites) return descriptor
  if (!timer.admitted || !timer.whole) {
    keys.push(NO_PAIR)
    return descriptor
  }
  const { pairs, state } = timer,
    pair = takePair(pairs)
  if (pair < 0) {
    keys.push(NO_PAIR)
    timer.whole = false
    failPending(state)
    letGo(timer)
    return descriptor
  }
  pairs.names[pair] = label
  keys.push(pairs.ring * PAIRS + pair)
  return withTimestamps(descriptor, state.resources!.sets[0], 2 * pair)
}

/** The queue takes `buffers`: the pairs of a timed one's passes are the round's while it is admitted,
 *  resolved at its close, one submission. In a round not admitted they stay held till the ring is let
 *  go: their slots hold times no reader saw, which a later pass the driver skips would seem to have
 *  written. A key of a ring let go, or `NO_PAIR`, is no pair: the admitted round it is submitted
 *  in cannot count it, and is given up. */
function heardSubmit(timer: OutsideTimer, buffers: Iterable<GPUCommandBuffer>) {
  const { pairs } = timer
  for (const buffer of buffers) {
    const keys = pairs.finished.get(buffer)
    if (!keys) continue
    pairs.finished.delete(buffer)
    if (!keys.length) timer.unread = true
    const part = pairs.count
    for (const key of keys) {
      const pair = key - pairs.ring * PAIRS
      if (pair < 0) timer.whole &&= !timer.admitted
      else if (timer.admitted) {
        pairs.submitted[pairs.count] = pair
        pairs.parts[pairs.count++] = part
      }
    }
  }
}

/** The rounds admitted before, whose readbacks are still in flight as a pass finds no pair free mid-session: each given up by
 *  a failed sample of its own (`GPU_TIMING_RING_LET_GO`) before the ring is let go (`letGo`), whose readbacks it destroys —
 *  their reads land nowhere, a read its ring's `destroy` cut short being no sample of anyone's —, where they vanished with no
 *  sample and their rounds went unreported. The last reader's close lets them go unread, as it drops the round under way. */
function failPending(state: TimingState) {
  const { pending } = state
  for (let k = 0; k < pending.length; k++) {
    state.emit(failedSample(pending[k]!, 'GPU_TIMING_RING_LET_GO'))
    state.tally.completedSamples++
  }
}

/**
 * The ring let go, what it made given back by its timer (`destroyTimingResources`): its query set
 * and resolve buffer handed to the engine's retire list — a buffer not yet submitted may still
 * name the set, and a submit naming a destroyed one fails, its work dropped: the image would
 * change —, its readbacks destroyed, a read in flight landing nowhere, its rounds no more pending.
 * The next round that may be sampled makes others (`admits`). Its pairs, held or submitted, go
 * with it.
 */
function letGo({ state, pairs }: OutsideTimer) {
  destroyTimingResources(state, (resource) => retire(state.device, resource))
  pairs.held.fill(0)
  pairs.next = pairs.count = 0
  pairs.ring++
}

/** Pairs `[from, to)` resolved at once — from the aligned timestamp before, a resolve's offset a
 *  multiple of 256 bytes, those between them too — and copied into `read`. */
function resolvePairs(
  encoder: GPUCommandEncoder,
  { sets, resolve }: TimingResources,
  read: GPUBuffer,
  from: number,
  to: number,
) {
  const begin = 2 * from,
    end = 2 * to,
    aligned = begin - (begin % RESOLVE_ALIGN)
  encoder.resolveQuerySet(sets[0], aligned, end - aligned, resolve, aligned * 8)
  encoder.copyBufferToBuffer(resolve, begin * 8, read, begin * 8, (end - begin) * 8)
}

/** The pairs submitted in the round resolved at once, from the lowest to the highest, and read
 *  back in one submission, each buffer a part of its own in the queue's order; false with no
 *  readback left. */
function resolveRound(timer: OutsideTimer) {
  const { state, pairs, round } = timer,
    resources = state.resources!
  const tag: TimedRead = {
    frame: round,
    round,
    readerOnly: false,
    entries: [],
    used: 0,
    metadata: NO_METADATA,
  }
  const read = resources.readbacks.take(tag, resources.capacity * 8)
  if (!read) return false
  let low = PAIRS,
    high = 0
  for (let k = 0; k < pairs.count; k++) {
    const pair = pairs.submitted[k]
    tag.entries.push({ slot: 2 * pair, name: pairs.names[pair], part: pairs.parts[k] })
    low = Math.min(low, pair)
    high = Math.max(high, pair)
  }
  tag.used = (2 * high + 2) * 8
  const encoder = rawEncoder(state.device, { label: 'Trillion3D outside timestamps' })
  resolvePairs(encoder, resources, read, low, high + 1)
  state.device.queue.submit([encoder.finish()])
  resources.readbacks.submitted(read)
  state.pending.push(round)
  return true
}

/** Closes the round under way: admitted, it is sampled — 0 when it submitted no buffer, its pairs
 *  resolved, read back and freed when it has some —, left unread when it submitted copies alone, or
 *  given up when a pass of it could not be timed (no pair free, a ring let
 *  go) or no readback was left, its pairs then held as a round not sampled leaves them. */
function endOutsideRound(timer: OutsideTimer) {
  if (!timer.admitted) return
  const { state, pairs, round } = timer
  // Work held back goes now, while this round still counts what is submitted.
  sendHeldWork(state.device)
  timer.admitted = false
  if (timer.whole && !pairs.count) {
    if (!timer.unread) state.emit(emptySample(round))
  } else if (timer.whole && resolveRound(timer)) {
    for (let k = 0; k < pairs.count; k++) pairs.held[pairs.submitted[k]] = 0
  } else {
    state.emit(
      failedSample(round, timer.whole ? 'GPU_TIMING_READBACK_REFUSED' : 'GPU_TIMING_PAIR_LOST'),
    )
  }
  pairs.count = 0
}

/** The main view's frame begins, its round `round`: the round under way closes
 *  (`endOutsideRound`) and this one is admitted or refused alone (`admits`), `every` the session's
 *  cadence (`NEVER`: the round under way as a reader opens, its work so far unseen). */
export function nextOutsideRound(timer: OutsideTimer, round: number, every: number) {
  endOutsideRound(timer)
  timer.round = round
  timer.whole = true
  timer.unread = false
  timer.admitted = admits(timer.state, round, every)
}

/** Whether round `round` is sampled: the timer able — a disabled, failed or disposed one samples no
 *  round, its rounds unmeasured —, `every` main frames past the last admitted, its query set and
 *  readbacks made (at the first, and after the ring was let go), and a readback of its own free. */
function admits(state: TimingState, round: number, every: number) {
  if (every === NEVER || !state.enabled || state.disposed) return false
  if (round - state.lastFrame < every) return false
  try {
    state.resources ??= {
      ...createTimingQueries(state.device, QUERY_SET_SIZE),
      readbacks: timingReadbacks(state, QUERY_SET_SIZE * 8),
    }
  } catch (error) {
    state.enabled = false
    state.emit(failedSample(round, String(error)))
    return false
  }
  if (!state.resources.readbacks.available()) return false
  state.lastFrame = round
  return true
}

/** The last reader closed: the round under way is dropped unread — nothing resolved, read back
 *  nor sampled — and the ring let go, its pairs, held or submitted, and what it made with it
 *  (`letGo`). */
export function releaseOutside(timer: OutsideTimer) {
  timer.admitted = false
  letGo(timer)
}

/** The timer given up: its round unread, its ring let go (`releaseOutside`), no round admitted
 *  again. */
export function disposeOutside(timer: OutsideTimer) {
  timer.state.disposed = true
  releaseOutside(timer)
}
