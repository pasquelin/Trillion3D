import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { plant } from '../../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { sum } from '../../../../../math/src/scalar/quantile.ts'
import { createGpuTiming } from './timing.ts'
import type { GpuTimingSample } from './types.ts'
import type { Timeline } from './timeline.ts'
import { createTimeRecord, type TimeRecord } from '../record.ts'
import { sessionHandle } from '../../../gpu/core/sessionHandle.ts'
import { createWebgpuTimingState } from '../../../frame/backend/state/timing.ts'
import { beginTimingFrame, prepareGpuTiming } from '../../../frame/prepare/timing.ts'
import { endCpuFrame, fileFrameTimeOf } from '../../../frame/render/cpuSteps.ts'
import { HZ120 } from '../../../frame/scale/scaleFit.fixture.ts'
import { createCadenceTally } from '../../../frame/loop/cadenceTally.ts'
import { createFramePace } from '../../../frame/framePace.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'

/** A millisecond, in the nanoseconds the device's timestamps count. */
export const MS = 1_000_000n
/** `ms` as the device's timestamps, ns. */
export const ns = (...ms: number[]) =>
  ms.map((one) => BigInt(Math.round(one * 1000)) * (MS / 1000n))
/** The first query of a part: its resolve lands at a 256-byte offset, 32 timestamps (a contract of the timer's layout). */
export const PART_ALIGN = 32

/** The kit's device with timestamp queries, as a timer is measured on (`supported`); without them
 *  when not. */
export const timedDevice = (supported = true) =>
  fakeDevice({ features: supported ? ['timestamp-query'] : [] })

/** A timer on the timed device, on `timeline` where one is given (its own otherwise);
 *  `image(frame, passes)` encodes one image whose passes the device timed at `passes` (ms pairs)
 *  and submits it, its readback not yet landed — the queue told it took the image now where
 *  `taken` (`markSubmitted`). */
export function timer(sampleEveryFrames = 1, timeline?: Timeline) {
  const f = timedDevice(),
    samples: GpuTimingSample[] = []
  const timing = createGpuTiming(f.device, {
    sampleEveryFrames,
    timeline,
    onSample: (sample) => void samples.push(sample),
  })
  const image = (frame: number, passes: [number, number][], taken = false) => {
    const encoder = timing.createEncoder(frame)
    for (const _ of passes) encoder.beginComputePass({ label: 'pass' }).end()
    encoder.finish()
    if (taken) timing.markSubmitted(encoder)
    const sampled = timing.isSampled(encoder)
    // Its readback: where its part's timestamps were copied, into the buffer the ring gave it.
    const copy = sampled ? f.copies.at(-1) : undefined
    if (copy)
      plant(
        copy.to,
        copy.toOffset,
        passes.flatMap(([begin, end]) => [BigInt(begin) * MS, BigInt(end) * MS]),
      )
    timing.submitted(encoder, { frame })
    return sampled
  }
  return { f, timing, samples, image }
}

/** A session on a timed device (without timestamp queries when `supported` is false), its world's
 *  record of the frame's time in its context (`time`, a record of its own by default), its timer
 *  prepared through the session's handle (`prepareGpuTiming`; the device itself, no handle, with
 *  `bare`): no trace, no stage profile, no listened channel; a fixed render scale unless `auto`.
 *  `rt.run.frame` is the image the next frame enters with. */
export function timedSession({
  auto = false,
  time = createTimeRecord(),
  bare = false,
  supported = true,
}: { auto?: boolean; time?: TimeRecord; bare?: boolean; supported?: boolean } = {}) {
  const f = timedDevice(supported),
    session = bare ? { device: f.device } : sessionHandle(f.device, '@t3d:1')
  const main = {
    scale: {
      bounds: { auto },
      rules: {},
      steered: false,
      observe() {},
      untimed() {},
      between() {},
      noteCpu() {},
      frameIntervalMs: 2 * HZ120,
      refreshMs: HZ120,
      // The loop's cadence totals and its pace, which each frame's row files (`fileCadence`).
      tally: createCadenceTally(),
      pace: createFramePace(),
    },
  }
  const rt = {
    timing: createWebgpuTimingState(undefined, undefined, time),
    views: { main, active: main, persistent: [] },
    diag: { traceEnabled: false, listened: false, engineDiagnostic() {} },
    bounce: {},
    run: { frame: 1, frameVerdict: 'drawn' },
    context: { time },
  } as unknown as WebgpuPagesRuntime
  prepareGpuTiming(rt, session.device)
  return { f, rt, time, device: session.device }
}

/** Finishes `encoder` with `passes` compute passes begun on it (one per pair of `timestamps` by
 *  default), then writes the timestamps (ns) where its resolve copied them, as the device would
 *  have; its command buffer, and whether it was timed. */
export function finishTimed(
  f: ReturnType<typeof timedDevice>,
  encoder: GPUCommandEncoder,
  timestamps: bigint[] = [],
  passes = timestamps.length / 2,
) {
  const copies = f.copies.length
  for (let pass = 0; pass < passes; pass++)
    encoder.beginComputePass({ label: 'Trillion3D sky light scene' }).end()
  const buffer = encoder.finish()
  const copy = f.copies.length > copies ? f.copies.at(-1)! : undefined
  if (copy) plant(copy.to, copy.toOffset, timestamps)
  return { buffer, timed: !!copy }
}

type Session = ReturnType<typeof timedSession>

/** An encoder of the work outside the images made now through the session's door with one pass on
 *  it, the pass's two timestamps at `[begin, end]` ms where its pair resolves from when it was timed,
 *  as the device would write them; `submit` finishes it and submits it. */
export function openOutside(
  { f, rt, device }: Session,
  begin: number,
  end: number,
  label = 'Trillion3D texture tiles',
) {
  const encoder = device.createCommandEncoder({ label })
  encoder.beginComputePass({ label }).end()
  const at = f.passDescriptors.at(-1)!.timestampWrites?.beginningOfPassWriteIndex
  if (at !== undefined) writeOutsideStamps(rt, at, begin, end)
  return { encoder, timed: at !== undefined, submit: () => device.queue.submit([encoder.finish()]) }
}

/** Timestamps `ms` where the work outside the images resolves them from `slot` on, as the device
 *  would write them. */
export function writeOutsideStamps(rt: WebgpuPagesRuntime, slot: number, ...ms: number[]) {
  plant(rt.timing.outside!.state.resources!.resolve, slot * 8, ns(...ms))
}

/** How many pairs of the work outside the images are held now: one more for each pass timed. */
export const heldPairs = ({ timing }: WebgpuPagesRuntime) => sum(timing.outside!.pairs.held)

/** `openOutside` submitted at once: whether it was timed. */
export function outside(session: Session, begin: number, end: number) {
  const work = openOutside(session, begin, end)
  work.submit()
  return work.timed
}

/** The main image under way, its one pass at `[begin, end]` ms when sampled, submitted — the queue
 *  told it took the image now where `taken` (`markSubmitted`). */
export function sampledImage({ f, rt }: Session, begin: number, end: number, taken = false) {
  const timer = rt.timing.gpuTiming!
  const encoder = timer.createEncoder(rt.run.frame)
  finishTimed(f, encoder, ns(begin, end))
  if (taken) timer.markSubmitted(encoder)
  timer.submitted(encoder, {})
}

/** One frame of `rt`: its entry (`beginTimingFrame`), `draw` encoding its work, then its close as
 *  the host's (`endCpuFrame`) and its row (`fileFrameTimeOf`, `cpuMs` its main-thread time), the
 *  image's number moved on when drawn or held still (`advanceImageNumber`). */
export function frameOf(rt: WebgpuPagesRuntime, draw: () => void = () => {}, cpuMs = 2.45) {
  beginTimingFrame(rt)
  draw()
  endCpuFrame(rt)
  fileFrameTimeOf(rt, cpuMs)
  const { frameVerdict } = rt.run
  if (frameVerdict !== 'heldOnAnswer' && frameVerdict !== 'targetsAwaited') rt.run.frame++
}

/** A main image's sample as its timer emits it: its GPU time, ms, one pass on a 100 µs grid, its
 *  round the frame's own (every frame drawn, the session's counter and the image's number agree). */
export const mainSample = (frame: number, submittedMs: number): GpuTimingSample => ({
  frame,
  round: frame,
  totalMs: null,
  frameMs: submittedMs,
  frameMsReason: null,
  pairs: { valid: 1, unwritten: 0, invalid: 0 },
  submittedMs,
  hostGapMs: 0,
  idleBetweenMs: 0.4,
  passes: [{ name: 'Trillion3D visibility primary', gpuMs: submittedMs, ownMs: submittedMs }],
  gridNs: 100_000,
})
