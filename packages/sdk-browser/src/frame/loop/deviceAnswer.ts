import { gpuDeviceLedgerOf } from '../../gpu/core/deviceLedger.ts'
import { grantPending } from '../../gpu/core/errorScope.ts'
import {
  compilingNow,
  pipelinesCompiling,
  pipelinesSettled,
} from '../../lighting/deferred/compileLedger.ts'
import { litProgramPending } from '../prepare/contractLight.ts'
import { askFramePipelines, askFramePipelinesMoved } from './framePipelines.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { heldTargetGrant } from '../backend/state/gpu.ts'
import { sortedTranslucencyCode } from '../../modules/sortedTranslucency/engine.ts'
import { objectShadowTableAwaited } from '../../blend/objectShadow/objectShadowSelf.ts'
import { DEVICE_ANSWER, DEVICE_ANSWERS } from '../../diagnostic/why/names.ts'

/** One answer the device may still owe the frame: its index in `DEVICE_ANSWERS` (`at`), whether it
 *  is pending, read without allocating (the held frame asks it every frame), and the promise it
 *  settles with, `undefined` once given. */
type Answer = {
  at: number
  pending: (rt: WebgpuPagesRuntime) => boolean
  answer: (rt: WebgpuPagesRuntime) => Promise<unknown> | undefined
}
const answerOf = (at: number, answer: Answer['answer']): Answer => ({
  at,
  pending: (rt) => answer(rt) !== undefined,
  answer,
})

/** Every answer in flight the device may owe, in the order of `DEVICE_ANSWERS`, which both
 *  `deviceAnswering` and `deviceAnswer` read: the targets' grant the frames wait for (asked the
 *  held way, never one made aside), the lit program the device compiles, the sorted translucency's
 *  first buffers, the translucent shadows' packed table the records need, the compiles the frame
 *  waits for — counted while only asked whether (`pipelinesCompiling`); a trace names each compile
 *  by its label (`traceHeldOnAnswer`). */
const ANSWERS: readonly Answer[] = [
  answerOf(DEVICE_ANSWER['targets in flight'], (rt) => grantPending(heldTargetGrant(rt.gpu))),
  answerOf(DEVICE_ANSWER['lit program'], litProgramPending),
  answerOf(DEVICE_ANSWER['sorted translucency buffers'], (rt) =>
    sortedTranslucencyCode()?.oitBuffersAwaited(rt.gpu),
  ),
  answerOf(DEVICE_ANSWER['translucent object shadow table'], objectShadowTableAwaited),
  {
    at: DEVICE_ANSWER.pipelines,
    pending: (rt) => pipelinesCompiling(rt.gpu.device),
    answer: (rt) => pipelinesSettled(rt.gpu.device, true),
  },
]

const refusalOf = (rt: WebgpuPagesRuntime) => gpuDeviceLedgerOf(rt.gpu.device)?.refusal

/** What the device still answers for the frame — its targets, the lit program it compiles, the
 *  pipelines the next frame binds (`askFramePipelines`, asked here as a frame entry asks them) —,
 *  while it answers: an image drawn meanwhile would be incomplete or unlit, or
 *  compile on the frame, so the loop holds on it and a capture waits for it. `justEntered`: the
 *  loop asks right after the frame's entry asked, and a frame that moved nothing asks no more. Nothing is made while
 *  nothing is asked. */
export function deviceAnswer(rt: WebgpuPagesRuntime, justEntered = false) {
  const refusal = refusalOf(rt)
  if (refusal) return Promise.reject(refusal)
  if (justEntered) askFramePipelinesMoved(rt)
  else askFramePipelines(rt)
  // Each answer is asked once; the list is made only when one is in flight, so the frame with
  // none allocates nothing.
  let answers: Promise<unknown>[] | undefined
  for (const { answer } of ANSWERS) {
    const pending = answer(rt)
    if (pending !== undefined) (answers ??= []).push(pending)
  }
  return answers && Promise.all(answers)
}

/** Whether `deviceAnswer` has an answer in flight (`ANSWERS`, or the device's refusal), read
 *  without allocating: the held frame asks it every frame. The answer the frame is held on is kept
 *  as its index in `DEVICE_ANSWERS` (`run.heldOn`, -1 none). */
export function deviceAnswering(rt: WebgpuPagesRuntime) {
  let held = refusalOf(rt) ? DEVICE_ANSWER['device refusal'] : -1
  for (let i = 0; held < 0 && i < ANSWERS.length; i++)
    if (ANSWERS[i].pending(rt)) held = ANSWERS[i].at
  rt.run.heldOn = held
  return held >= 0
}

/** What is on its way to the session's images from its engine, for a load's report
 *  (`../../session/openWatch.ts`), empty with nothing: its programs, its targets and tables, its
 *  page queue, its texture tiles, a capture drawing. A pure read: the lit program is named by the
 *  ledger, never by `litProgramPending`, which resolves one, and a capture is read in place, its
 *  slot never marked wanted (`captureDrawing`). */
export function engineOnItsWay(rt: WebgpuPagesRuntime) {
  const waits = compilingNow(rt.gpu.device),
    { residency } = rt.services,
    tiles = rt.vis.textures?.counters
  for (const { at, pending } of ANSWERS)
    if (at !== DEVICE_ANSWER['lit program'] && at !== DEVICE_ANSWER.pipelines && pending(rt))
      waits.push({ what: DEVICE_ANSWERS[at], done: 0 })
  if (residency.busy) waits.push({ what: 'pages entering the pool', done: residency.arrivals })
  if (tiles?.pending) waits.push({ what: 'texture tiles loading', done: tiles.served })
  if (rt.capture.drawing) waits.push({ what: 'a capture drawing', done: 0 })
  return waits
}

/** The answer a frame held on targets the device has not granted waits for
 *  (`frameTargetsAwaited`), its index in `DEVICE_ANSWERS`: the grant still in flight, or settled,
 *  so refused at this size, and waiting to be asked again (`retryAt`). */
export const targetsAwaitedOn = (rt: WebgpuPagesRuntime) =>
  heldTargetGrant(rt.gpu)?.settled
    ? DEVICE_ANSWER['targets refused']
    : DEVICE_ANSWER['targets in flight']
