// THE RENDERER'S ONE READER OF THE PASS SLOTS (`./table.ts`): a row's code once its family arrived,
// encoded at its points; the fetch of the code an image wants — waited for by the preparation and by
// a capture, which know it ahead, and by a page's read; never by a frame after the preparation, which
// draws on without the row and takes it the frame after it arrived; by none while a refusal's pause
// runs —; and what the frame reads of a row — its lit
// program's resources, its history's convergence, its metric — as its code gives it, or as an image
// that drew none while it is absent.
import { families, familiesArriving } from '../../session/host/families.ts'
import { track, trackSwapped } from '../../lighting/deferred/compileLedger.ts'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { runAll } from '../../gpu/core/frameRetire.ts'
import type { WebgpuPagesCore, WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { DirectLightResources } from '../../lighting/deferred/program.ts'
import type { PagedShadowResources } from '../../lighting/shadows/pagedShadow/resources.ts'
import type { EveryImageTerm, UnsettledReason } from '../../diagnostic/why/names.ts'
import { frameRecord } from '../frameRecord.ts'
import { viewKey } from '../backend/state/viewKey.ts'
import { PASS_SLOTS } from './table.ts'
import { arrivalTelling } from './arrivalTelling.ts'
import { moduleStopped } from './moduleFollow.ts'
import type {
  PassFrame,
  PassPoint,
  PassSlot,
  PassSlotCode,
  PassSlotFamily,
  SlotMetricKey,
  ViewHolds,
} from './passSlot.ts'

/** The code of `slot` once its family arrived; none before. Read by what the family holds
 *  (`held`), never by an ask: a read starts no fetch. */
const slotCode = (slot: PassSlot): PassSlotCode | undefined =>
  families[slot.family].held()?.passSlot

/** Whether the image wants the code of `slot` and it has not arrived: what an ask fetches. */
const wantedAbsent = (slot: PassSlot, rt: WebgpuPagesRuntime) =>
  !families[slot.family].arrived && slot.wanted(rt)

/** The resources of a row that fills none: one list, so an image reads it without making one. */
const NO_FILLS: NonNullable<PassSlot['fills']> = []

/** The name each row's code is tracked under on the compile ledger, by its rank in the table: made
 *  once, never at a frame. */
const CODE_LABELS = PASS_SLOTS.map((slot) => `${slot.family} code`)

/** The views an image of passed each row's point, by the row's rank, under the view's key: a row
 *  whose code is absent reads its metric from the first image that would have encoded it, as the
 *  code makes its state there; a view let go is let go here too. */
const PASSED = PASS_SLOTS.map(() => new WeakSet<object>())

/** What a point hands its passes and they hand back, refilled at each call. */
const passFrame = frameRecord({ water: undefined, shadowPages: undefined } as PassFrame)

/** The ranks of the rows standing at each point, in the table's order: found once, never at a
 *  frame, so a point walks its own rows alone. */
const POINT_ROWS = new Map<PassPoint, number[]>()
PASS_SLOTS.forEach((slot, at) => {
  for (const point of slot.points) {
    const rows = POINT_ROWS.get(point)
    if (rows) rows.push(at)
    else POINT_ROWS.set(point, [at])
  }
})

/** The passes of the rows standing at `point`, in the table's order, whose code arrived: each
 *  encoded where the renderer called it before it moved. A row whose code is absent draws nothing:
 *  the image is drawn without it while it is on its way (`askPassSlots`). Returns what the passes
 *  handed back at this point alone (`PassFrame.water`), read before the next point; `shadowPages`
 *  the shadow maps' set the point hands its passes (`shadowPagesCleared`), none elsewhere. */
export function encodePoint(
  rt: WebgpuPagesRuntime,
  point: PassPoint,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  shadowPages?: PagedShadowResources,
): Readonly<PassFrame> {
  passFrame.device = device
  passFrame.encoder = encoder
  passFrame.cam = cam
  passFrame.water = undefined
  passFrame.shadowPages = shadowPages
  const rows = POINT_ROWS.get(point)
  if (!rows) return passFrame
  for (let i = 0; i < rows.length; i++) {
    const at = rows[i]
    PASSED[at].add(viewKey(rt.gpu))
    slotCode(PASS_SLOTS[at])?.encode?.(rt, point, passFrame)
  }
  return passFrame
}

/** Each row's telling of its code's arrival, by the row's rank (`arrivalTelling`): a runtime told
 *  once the code arrives, whichever round brings it — its own, a capture's, another runtime's —, and
 *  at the end of each refused round's pause before, so a view at rest asks the next. */
const telling = PASS_SLOTS.map(() => arrivalTelling())

/** The programs the next image binds of each row whose code arrived and that the image wants
 *  (`PassSlot.wanted`, read for this runtime), asked by that code (`PassSlotCode.ask`): at each
 *  frame's entry (`askPassSlots`), and once more at the preparation's end for a row that did not
 *  ask at its last entry's ask (`asked`, `slotsAsking`) — a code that arrived after it —, so its
 *  programs are made for the first image too. A row no image waits for (`PassSlot.ahead`) asks
 *  nothing while the session prepares (`preparing`): prepare asks it last (`startSlotsAhead`). A
 *  row the image does not want asks nothing — a code
 *  loaded by another session or an earlier view works for no view that does not draw it, a raw
 *  view rigs no probe —: what it gives back is its release's (`PassSlotCode.release`,
 *  `releaseView`). Whether a code asks any: none where none asked, so a preparation whose rows all
 *  asked before waits for nothing more. */
export function askSlotPrograms(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  asked?: readonly boolean[],
  preparing = false,
) {
  let asks = false
  for (let at = 0; at < PASS_SLOTS.length; at++) {
    const slot = PASS_SLOTS[at],
      code = slotCode(slot)
    if (asked?.[at] || (preparing && slot.ahead) || !code?.ask || !slot.wanted(rt)) continue
    code.ask(rt, device)
    asks = true
  }
  return asks
}

/** The programs of the rows no image waits for (`PassSlot.ahead`) whose code arrived and that the
 *  image wants, asked by their code (`PassSlotCode.ask`) once every program the first image binds
 *  landed (`finishPreparation`): they never share the compiler with those, and the first image is
 *  drawn without the row until they land (#1677). A code that arrives later is asked by the frame
 *  entry after its arrival (`askPassSlots`). */
export function startSlotsAhead(rt: WebgpuPagesRuntime, device: GPUDevice) {
  for (const slot of PASS_SLOTS) {
    const code = slot.ahead ? slotCode(slot) : undefined
    if (code?.ask && slot.wanted(rt)) code.ask(rt, device)
  }
}

/** Whether each row the image wants ended compiling what it runs for pixels of several closures
 *  (`PassSlotCode.closuresLanded`), every one asked whatever the first answers. */
export function slotsClosuresLanded(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let landed = true
  for (const slot of PASS_SLOTS) {
    const code = slotCode(slot)
    if (code?.closuresLanded && slot.wanted(rt) && !code.closuresLanded(rt, device)) landed = false
  }
  return landed
}

/** The code of each row fetched as the preparation of the session `rt` starts (`PassSlot.early`)
 *  that its first images would draw, asked: on its way beside the preparation's steps,
 *  where it was asked only at their end (`askPassSlots`), a round trip after them (#1677). Asked
 *  even once arrived, which costs nothing: each session that draws it asks it, as the frame census
 *  records. Nothing awaited: the preparation's end waits for it where the image wants its row. */
export function fetchSlotsEarly(rt: WebgpuPagesRuntime) {
  for (const slot of PASS_SLOTS) if (slot.early?.(rt)) families[slot.family].get()
}

/** The rows whose code asks the programs the next image binds (`askSlotPrograms`), by rank, read
 *  for `rt` now: what the ask just made asked, which the preparation's end does not ask again. */
export const slotsAsking = (rt: WebgpuPagesRuntime) =>
  PASS_SLOTS.map((slot) => !!slotCode(slot)?.ask && slot.wanted(rt))

/**
 * The code of each row the image wants (`PassSlot.wanted`) and that has not arrived, asked: its
 * family fetched; a row whose code arrived asks the programs its next image binds
 * (`PassSlotCode.ask`). At the preparation (`preparing`), what the world's options want is known ahead:
 * the round is tracked on the compile ledger as one the frames wait for (`track`, held), and
 * prepare's end waits for it, as for a program its first image binds; a round refused settles, the
 * refusal told on the world's error channel, and the first image is drawn without the row — but for a
 * row no image waits for (`PassSlot.ahead`), whose round is swapped in at the preparation too, as
 * after it (#1677). After the preparation no frame waits for a code: the image draws on without the row, the round tracked as a
 * program swapped in (`trackSwapped`), which a page's read waits for (`swapsSettled`, a flush, a
 * capture's landings) so the image it reads is drawn with the row, and the code's arrival, whichever
 * round brings it, moves the view's resources (`telling`), so the frame after it takes the row
 * in; a round refused is told once per round, and while its pause runs (`resting`) no round is asked
 * and nothing waits for it; its end moves them too, and the first entry after it asks the next round
 * (`onDemand.ts`). The
 * last ask of a frame's entry (`askFramePipelines`).
 */
export function askPassSlots(rt: WebgpuPagesRuntime, device: GPUDevice, preparing: boolean) {
  askSlotPrograms(rt, device, undefined, preparing)
  for (let at = 0; at < PASS_SLOTS.length; at++) {
    const slot = PASS_SLOTS[at]
    if (!wantedAbsent(slot, rt)) continue
    const family = families[slot.family],
      held = preparing && !slot.ahead
    if (!held) telling[at](rt, family)
    // Refused within its pause: no round asked, nothing waits; the first ask after it starts one.
    if (family.resting()) continue
    family.get()
    if (held) track(device, family.settled(), true, CODE_LABELS[at])
    else trackSwapped(device, family.settled(), CODE_LABELS[at])
  }
}

/** Whether a row that says what it draws (`PassSlot.shows`), its code arrived, is wanted and may stand
 *  in the boxes `holds` keeps: the session's first image waits for its programs (`../loop/firstImageWaits.ts`). */
export function slotsInView(rt: WebgpuPagesRuntime, holds?: ViewHolds) {
  for (const slot of PASS_SLOTS)
    if (families[slot.family].arrived && slot.shows?.(rt, holds) && slot.wanted(rt)) return true
  return false
}

/** Whether the code of a row the image wants is on its way, but for a row no image waits for
 *  (`PassSlot.ahead`), a round refused, within its pause, and a row that shows nothing in the boxes
 *  `holds` keeps, or does not say (`PassSlot.shows`): what the session's first image waits for
 *  (`../loop/firstImageWaits.ts`), the frames loading the rest meanwhile. Not read past it. */
export function slotsArriving(rt: WebgpuPagesRuntime, holds?: ViewHolds) {
  for (const slot of PASS_SLOTS)
    if (
      !slot.ahead &&
      wantedAbsent(slot, rt) &&
      !families[slot.family].resting() &&
      slot.shows?.(rt, holds)
    )
      return true
  return false
}

/** The code of each row the active view wants, asked, and what settles once every round asked has
 *  ended — the code arrived or refused —; none where none is on its way (`familiesArriving`, the
 *  families' one wait). What a capture waits for before its first image: it knows its view at its
 *  call, and draws its images with the rows its view wants, or without them where the code was
 *  refused within its pause, or once the refusal is told; the wait ends with the session closed or
 *  let go (`rt.signal`, which `disposeSession` aborts). */
export const passSlotsArrived = (rt: WebgpuPagesRuntime) =>
  familiesArriving(
    PASS_SLOTS.filter((slot) => wantedAbsent(slot, rt)).map(({ family }) => family),
    { signal: rt.signal },
  )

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

/** The switches of the lit program's view uniform the rows' arrived code turns on this image
 *  (`PassSlotCode.switches`): none of a row whose code is absent — the lit program's stand-in path,
 *  its key unchanged: the switches are a word of its uniform. */
export function slotSwitches(rt: WebgpuPagesRuntime) {
  let bits = 0
  for (const slot of PASS_SLOTS) bits |= slotCode(slot)?.switches?.(rt) ?? 0
  return bits
}

/** The image submitted: each row's arrived code told (`PassSlotCode.submitted`), what it copied
 *  for the CPU mapped. */
export function slotsSubmitted(rt: WebgpuPagesCore) {
  for (const slot of PASS_SLOTS) slotCode(slot)?.submitted?.(rt)
}

/** The unsettled bits of the rows whose history still converges (`PassSlot.settles`), each by
 *  `bits`, the frame's own: none while a code is absent, which holds no history. */
export function slotsSettling(rt: WebgpuPagesRuntime, bits: Record<UnsettledReason, number>) {
  let mask = 0
  for (const slot of PASS_SLOTS)
    if (slot.settles && slotCode(slot)?.settling?.(rt)) mask |= bits[slot.settles]
  return mask
}

/** Whether a row whose code arrived stands in for the lit image of the image being encoded
 *  (`PassSlotCode.replacesLighting`), read once its `litImage` point passed: the lighting is then
 *  set up and not drawn. */
export const slotsReplaceLighting = (rt: WebgpuPagesRuntime) => anySlot(rt, 'replacesLighting')

/** The questions of a row's arrived code answered yes or no for the image (`anySlot`). */
type SlotQuestion = 'replacesLighting' | 'movesBySelf' | 'sealsPyramid'

/** Whether a row whose code arrived answers yes to `question` for the image: none while its code
 *  is absent. Read every image: allocation-free. */
function anySlot(rt: WebgpuPagesRuntime, question: SlotQuestion) {
  for (const slot of PASS_SLOTS) if (slotCode(slot)?.[question]?.(rt)) return true
  return false
}

/** The row answering to each term of a quiet view drawn again (`PassSlot.term`), found once. */
const TERM_ROWS = new Map(PASS_SLOTS.flatMap((row) => (row.term ? [[row.term, row] as const] : [])))

/** Whether the row answering to the term `term` draws a quiet view again (`PassSlot.term`): its
 *  code's answer (`PassSlotCode.drawsAgain`), none while its code is absent — it holds no run.
 *  Read every frame: allocation-free. */
export function slotDrawsAgain(rt: WebgpuPagesRuntime, term: EveryImageTerm) {
  const slot = TERM_ROWS.get(term)
  return !!(slot && slotCode(slot)?.drawsAgain?.(rt))
}

/** Whether a row whose code arrived drew something into the image being encoded that moved by
 *  itself (`PassSlotCode.movesBySelf`): none while its code is absent, which drew nothing. Read
 *  every image: allocation-free. */
export const slotsMoveBySelf = (rt: WebgpuPagesRuntime) => anySlot(rt, 'movesBySelf')

/** Whether a row whose code arrived builds the depth's pyramid again over the depth at its
 *  `writtenSurfaces` point of the image about to be encoded, trace layers included
 *  (`PassSlotCode.sealsPyramid`): none while its code is absent. Read every image:
 *  allocation-free. */
export const slotsSealPyramid = (rt: WebgpuPagesRuntime) => anySlot(rt, 'sealsPyramid')

/** What each arrived code keeps on `device` for the classes a census let go, pruned
 *  (`PassSlotCode.prune`), beside the classes' own prune (`../loop/framePipelines.ts`). */
export function pruneSlots(device: GPUDevice) {
  for (const slot of PASS_SLOTS) slotCode(slot)?.prune?.(device)
}

/**
 * The module behind the row of `family` stopped (`Engine.releasePassSlot`, outside any frame): all
 * its code holds of the session `rt` — every view's — given back (`PassSlotCode.release`), and,
 * where it held any, what it retired destroyed at once (`destroyRetired`: held back only where an
 * encoder still open may name it) — a page that draws no more, or that starts the module again
 * before its next image, would otherwise keep those bytes alive and counted on the device's budget
 * until a later submit —, and every view drawn again once, as after a write of the context its
 * `wanted` reads (`settingsWritten`), so a view at rest shows its image without the row. A turn of
 * the module's word (`mark`) draws the views again whether the code held any or not — never
 * arrived, refused, or holding nothing —: a still image's predicates read the row's `wanted` (a
 * preparation, a read waiting for the code), which the turn moves. A session told as it opens while
 * the module is off (`mark` false) read the word as it was prepared: its views are drawn again only
 * where the code held some, and a world that says nothing writes no setting at an opening. Whether
 * it held any.
 */
function releasePassSlot(rt: WebgpuPagesRuntime, family: PassSlotFamily, mark: boolean) {
  const slot = PASS_SLOTS.find((row) => row.family === family)
  return moduleStopped(rt, !!(slot && slotCode(slot)?.release?.(rt)), mark)
}

/** The session closing (`disposeWebgpuPages`): what each arrived code holds of the session itself
 *  given back (`PassSlotCode.release`) — the path tracer's own scene trace, the volumes' scene, the
 *  decals' store, the programs —, once its views let theirs go, retired and destroyed with the rest
 *  the close retired. One step of the close for every row: no module adds one of its own. Every
 *  row is asked even after one threw, as every step of the close runs (`runAll`): the first error
 *  thrown once all were asked. */
export function releaseSlotsHeld(rt: WebgpuPagesRuntime) {
  runAll(PASS_SLOTS.map((slot) => () => void slotCode(slot)?.release?.(rt)))
}

/** The module behind a row of the pass slots started (`Engine.passSlotStarted`): every view drawn
 *  again once, as after a write of the context its `wanted` reads (`settingsWritten`), so a view at
 *  rest — whose revisions a module's gate does not move — shows the row's image again, its code
 *  asked where the image wants it and drawn the image after it arrived. */
const passSlotStarted = (rt: WebgpuPagesRuntime) => settingsWritten(rt.context)

/** What the session `rt`'s engine says to the pass slots outside any frame: a row's module stopped
 *  (`Engine.releasePassSlot`) or started (`Engine.passSlotStarted`). */
export const passSlotEngine = (rt: WebgpuPagesRuntime) => ({
  releasePassSlot: (family: PassSlotFamily, mark = true) => releasePassSlot(rt, family, mark),
  passSlotStarted: () => passSlotStarted(rt),
})

/** A view parked or let go: what each arrived code holds for the view of `gpu` given back
 *  (`PassSlotCode.releaseView`); a row whose code is absent, or that keeps nothing by view, does
 *  nothing. */
export function releaseSlotViews(gpu: { viewKey?: object }) {
  for (const slot of PASS_SLOTS) slotCode(slot)?.releaseView?.(gpu)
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
