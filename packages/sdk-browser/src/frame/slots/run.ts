// THE RENDERER'S ONE READER OF THE PASS SLOTS (`./table.ts`): a row's code once its family arrived,
// encoded at its points; the fetch of the code an image wants, its frames held on the compile ledger
// until it arrives; and what the frame reads of a row — its lit program's resources, its history's
// convergence, its metric — as today's code gives it, or as an image that drew none while it is absent.
import { families } from '../../session/host/families.ts'
import { track } from '../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { DirectLightResources } from '../../lighting/deferred/program.ts'
import type { UnsettledReason } from '../../diagnostic/why/names.ts'
import { frameRecord } from '../frameRecord.ts'
import { viewKey } from '../backend/state/viewKey.ts'
import { PASS_SLOTS } from './table.ts'
import type { PassFrame, PassPoint, PassSlot, PassSlotCode, SlotMetricKey } from './passSlot.ts'

/** The code of `slot` once its family arrived; none before. Read by what the family holds
 *  (`held`), never by an ask: a read starts no fetch. */
const slotCode = (slot: PassSlot): PassSlotCode | undefined => families[slot.family].held()?.passSlot

/** The resources of a row that fills none: one list, so an image reads it without making one. */
const NO_FILLS: NonNullable<PassSlot['fills']> = []

/** The name each row's code is tracked under on the compile ledger, by its rank in the table: made
 *  once, never at a frame. */
const CODE_LABELS = PASS_SLOTS.map((slot) => `${slot.family} code`)

/** The views an image of passed each row's point, by the row's rank, under the view's key: a row
 *  whose code is absent reads its metric from the first image that would have encoded it, as the
 *  code makes its state there; a view let go is let go here too. */
const PASSED = PASS_SLOTS.map(() => new WeakSet<object>())

/** What a point hands its passes, refilled at each call. */
const passFrame = frameRecord({} as PassFrame)

/** The passes of the rows standing at `point`, in the table's order, whose code arrived: each
 *  encoded where the renderer called it before it moved. A row whose code is absent draws nothing:
 *  an image that wants it was held until it arrived (`askPassSlots`). */
export function encodePoint(
  rt: WebgpuPagesRuntime,
  point: PassPoint,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  passFrame.device = device
  passFrame.encoder = encoder
  passFrame.cam = cam
  for (let at = 0; at < PASS_SLOTS.length; at++) {
    const slot = PASS_SLOTS[at]
    if (!slot.points.includes(point)) continue
    PASSED[at].add(viewKey(rt.gpu))
    slotCode(slot)?.encode(rt, point, passFrame)
  }
}

/**
 * The code of each row the image wants (`PassSlot.wanted`) and that has not arrived, asked: its
 * family fetched, the round in flight tracked on the compile ledger as one the frames wait for
 * (`track`, held), so the frame is held showing the image before, and prepare's end waits for it,
 * as for a program compiling. A round that failed settles, and the next entry asks a new one: frames
 * stay held, never drawn without the code. The last ask of a frame's entry (`askFramePipelines`).
 */
export function askPassSlots(rt: WebgpuPagesRuntime, device: GPUDevice) {
  for (let at = 0; at < PASS_SLOTS.length; at++) {
    const slot = PASS_SLOTS[at]
    const family = families[slot.family]
    if (family.arrived || !slot.wanted(rt)) continue
    family.get()
    track(device, family.settled(), true, CODE_LABELS[at])
  }
}

/** The lit program's resources the rows fill (`PassSlot.fills`): each none, then filled by the
 *  code that arrived; a resource whose code is absent stays none, and the lighting binds its
 *  stand-in, as for an image that drew none. */
export function fillSlotResources(
  rt: WebgpuPagesRuntime,
  into: DirectLightResources,
  lit: boolean,
) {
  for (const slot of PASS_SLOTS) {
    for (const field of slot.fills ?? NO_FILLS) into[field] = undefined
    slotCode(slot)?.resources?.(rt, into, lit)
  }
}

/** The unsettled bits of the rows whose history still converges (`PassSlot.settles`), each by
 *  `bits`, the frame's own: none while a code is absent, which holds no history. */
export function slotsSettling(rt: WebgpuPagesRuntime, bits: Record<UnsettledReason, number>) {
  let mask = 0
  for (const slot of PASS_SLOTS)
    if (slot.settles && slotCode(slot)?.settling?.(rt)) mask |= bits[slot.settles]
  return mask
}

/** The metric `key` of the row that publishes it: its code's reading where the code holds one;
 *  else, once an image of the view passed the row's point, the row's reading for a view that draws
 *  none (`PassSlot.idleMetric`), and `null` before — one rule whether the code arrived, in this
 *  session or another, or not. */
export function slotMetric(rt: WebgpuPagesRuntime, key: SlotMetricKey) {
  for (let at = 0; at < PASS_SLOTS.length; at++) {
    const slot = PASS_SLOTS[at]
    if (slot.metric !== key) continue
    const reading = slotCode(slot)?.metrics?.(rt)
    if (reading) return reading
    const view = rt.gpu.viewKey
    return (view && PASSED[at].has(view) && slot.idleMetric?.(rt)) || null
  }
  return null
}
