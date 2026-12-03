import { gpuDeviceLedgerOf, type GpuDeviceLedger, type HeldAllocation } from './deviceLedger.ts'
import { oncePerDevice } from './oncePerDevice.ts'
import { queueSubmits, sessionReleased, sharedGpuDevice } from './sessionHandle.ts'

/** A resource the retire list frees: a buffer, a texture, a pool of them — whose bytes it declares
 *  (`retiredBytes`) where the ledger does not count it as one (`GpuDeviceLedger.retiring`). */
type Retired = { destroy(): void; readonly retiredBytes?: number }

/** A retired resource, the session that retired it (the device `retire` was given: a session's
 *  handle, or the shared device itself for what every session shares), the sequence number the next
 *  encoder had when it was retired — the encoders numbered below it, still open, may bind it —, and
 *  the ledger that gives its bytes back to the limit's admissions until it is destroyed
 *  (`GpuDeviceLedger.retiring`). */
interface Waiting {
  readonly resource: Retired
  readonly session: GPUDevice
  readonly before: number
  readonly ledger: GpuDeviceLedger | undefined
  readonly bytes: number
}

/** The resources retired on each device and not yet destroyed; every session's handle on
 *  a device shares its device's list. */
const retiredOf = oncePerDevice((): Waiting[] => [])

/** The encoders open on each device: made (`openEncoder`) and not yet settled, oldest first. */
const openOf = oncePerDevice((): Set<GPUCommandEncoder> => new Set())

/** The sequence number the next encoder made on each device takes. */
const sequenceOf = oncePerDevice(() => ({ next: 0 }))

/** The submits each device has taken (`destroyRetired` with the encoder it took): the age an open encoder is measured in. */
const submitsOf = oncePerDevice(() => ({ count: 0 }))

/** The submits an encoder may stay open across before it is reported as leaked. */
const STALE_AFTER_SUBMITS = 240

/** The encoders already reported as stale: said once. */
const reportedStale = new WeakSet<GPUCommandEncoder>()

/** An encoder made here: the open set it belongs to (its settle leaves it), the session that made it and its sequence number. */
const made = new WeakMap<
  GPUCommandEncoder,
  { open: Set<GPUCommandEncoder>; session: GPUDevice; sequence: number; submits: number }
>()

/** The encoders already settled: a release asked of one runs at once. */
const settledEncoders = new WeakSet<GPUCommandEncoder>()
/** The encoders the queue took (`commitSubmitted`), among the settled. */
const submittedEncoders = new WeakSet<GPUCommandEncoder>()

/**
 * Makes an encoder with `make` and registers it as open on `device`, with its sequence number: it is open until its maker
 * settles it (submitted or dropped), and a resource retired meanwhile outlives it. The one place an encoder becomes open:
 * the code that made it settles it on every exit, so no encoder is ever left open by a lost owner.
 */
export function openEncoder(device: GPUDevice, make: () => GPUCommandEncoder) {
  const encoder = make(),
    shared = sharedGpuDevice(device),
    open = openOf(shared)
  open.add(encoder)
  made.set(encoder, {
    open,
    session: device,
    sequence: sequenceOf(shared).next++,
    submits: submitsOf(shared).count,
  })
  return encoder
}

/** Whether `encoder` was made by `openEncoder` (open or settled since). */
export const isMadeEncoder = (encoder: GPUCommandEncoder) => made.has(encoder)

/** Whether `encoder` was submitted or dropped. */
export const isSettledEncoder = (encoder: GPUCommandEncoder) => settledEncoders.has(encoder)

/** Whether the queue took `encoder`'s commands: what an image's work held past it asks, where a dropped image's was never written — read when
 *  asked, where a commit (`commitOnSubmit`) would be a closure an image. */
export const isSubmittedEncoder = (encoder: GPUCommandEncoder) => submittedEncoders.has(encoder)

/**
 * THE RETIRE LIST: a resource replaced while the image is encoded — a table grown, a
 * target remade — may still be named by commands of an encoder not yet submitted, so it is retired
 * here rather than destroyed. It is destroyed by the first `destroyRetired` (a frame's `queue.submit`,
 * `../../frame/render/encoder.ts`) that finds every encoder open at its retire settled, or by the
 * dispose of the session that retired it, after its last submit (`../../frame/io/metrics.ts`). Destroyed after the submit that names
 * it, it lives while that work runs: WebGPU frees a resource once the work submitted before its
 * `destroy` is done. One list per device and one walk a frame, no promise per resource. Where the
 * device itself was replaced (`replaced`), the old one can run nothing more and the resource is destroyed at once.
 */
export function retire(device: GPUDevice, resource: Retired, replaced = false) {
  // `replaced`: `device` was replaced, so no command naming the resource will ever be submitted and it goes at once.
  if (replaced) resource.destroy()
  else {
    const shared = sharedGpuDevice(device)
    // Given back to the limit at once: what is made in its place before the submit is admitted as
    // the state that submit leaves (`GpuDeviceLedger.retiring`).
    const ledger = gpuDeviceLedgerOf(device)
    const bytes = ledger ? ledger.retiring(resource, resource.retiredBytes) : 0
    retiredOf(shared).push({
      resource,
      session: device,
      before: sequenceOf(shared).next,
      ledger,
      bytes,
    })
  }
}

/** `resource` retired on `device` (`retire`) where there is one, else destroyed at once: with no
 *  device, no encoder can name it. Nothing where there is no resource. */
export function retireOrDestroy(device: GPUDevice | undefined, resource: Retired | undefined) {
  if (!resource) return
  if (device) retire(device, resource)
  else resource.destroy()
}

/**
 * `part` — what destroys its buffers and textures at once (`HeldAllocation.dispose`) — given back whole
 * with the image that may still name them: its dispose run once no encoder open at its retire may
 * bind them (`retire`), at once where there is no device or `device` was `replaced`; its bytes,
 * read now (`HeldAllocation.bytes`), given back to the ledger's admissions from now as a buffer's
 * retired alone are (`retiredBytes`, `GpuDeviceLedger.retiring`). The one retire of a part, where
 * a dispose wrapped in a resource of no bytes gave the ledger none back. Nothing where there is no
 * part.
 */
export function retireDisposable(
  device: GPUDevice | undefined,
  part: HeldAllocation | undefined,
  replaced = false,
) {
  if (!part) return
  const retired = { destroy: () => part.dispose(), retiredBytes: part.bytes }
  if (device) retire(device, retired, replaced)
  else retired.destroy()
}

/** The encoders of released sessions each device let go unsettled (`liveRecord`). */
const orphansOf = oncePerDevice(() => ({ count: 0 }))

/** The record of `encoder`, open on `shared`, while it can still reach its queue. One of a session
 *  released (`sessionReleased`) never will — its submits are dropped — so it holds nothing retired
 *  back: met unsettled (its teardown never ran `destroyAllRetired`), it leaves the open set,
 *  counted (`orphansOf`), its releases dropped with its session; `undefined`. */
function liveRecord(shared: GPUDevice, encoder: GPUCommandEncoder) {
  const record = made.get(encoder)
  if (record && !sessionReleased(record.session)) return record
  if (openOf(shared).delete(encoder)) orphansOf(shared).count++
  return undefined
}

/**
 * After a `queue.submit` on `device` (`submitted`, the encoder it took, no longer binds anything), or with none (a paused tab, a view released, a dispose): every resource retired whose open encoders have all settled goes — an encoder of a released session holds none back (`liveRecord`).
 * The list is compacted in place.
 */
export function destroyRetired(device: GPUDevice, submitted?: GPUCommandEncoder) {
  const shared = sharedGpuDevice(device)
  if (submitted) {
    submitsOf(shared).count++
    // Leaves the open set before anything else: a just-submitted encoder is never reported stale.
    openOf(shared).delete(submitted)
  }
  destroyUnheld(shared)
}

/** Every resource retired on `shared` that no live encoder open at its retire holds back goes —
 *  and every one `closing`, a session at its dispose, retired, whatever is open: only its own
 *  encoders, settled by then, can name what a session retired. The list is compacted in place. */
function destroyUnheld(shared: GPUDevice, closing?: GPUDevice) {
  const retired = retiredOf(shared)
  if (!retired.length) return
  // The open set is in sequence order: only its oldest live encoder can hold back what was retired.
  let oldest = Infinity
  for (const encoder of openOf(shared)) {
    const record = liveRecord(shared, encoder)
    if (record) {
      oldest = record.sequence
      break
    }
  }
  let kept = 0
  for (const waiting of retired) {
    if (waiting.session !== closing && oldest < waiting.before) retired[kept++] = waiting
    else {
      waiting.resource.destroy()
      waiting.ledger?.retired(waiting.bytes)
    }
  }
  retired.length = kept
}

/** What waits on `device`'s retire list: the resources retired not yet destroyed, the encoders
 *  open that can still hold them back (`liveRecord`) and the submits the oldest of those has stayed
 *  open across (`null` with none), and those of released sessions no teardown settled
 *  (`orphaned`: they held nothing back, but their releases never ran). */
export function retireBacklog(device: GPUDevice) {
  const shared = sharedGpuDevice(device),
    live = [...openOf(shared)].flatMap((encoder) => liveRecord(shared, encoder) ?? [])
  return {
    retired: retiredOf(shared).length,
    open: live.length,
    oldestOpenSubmits: live.length ? submitsOf(shared).count - live[0].submits : null,
    orphaned: orphansOf(shared).count,
  }
}

/**
 * Whether an encoder open on `device` has stayed open across more than `STALE_AFTER_SUBMITS` submits of the device and was not reported yet: a leaked encoder of a live session holds every other session's retired resources (one of a released session holds none, `liveRecord`).
 * The open set is walked oldest first, up to the first encoder young enough, skipping those already reported. Report only, the encoder is never destroyed here: its owner may still settle it. True once per encoder.
 */
export function staleOpenEncoder(device: GPUDevice) {
  const shared = sharedGpuDevice(device),
    count = submitsOf(shared).count
  for (const encoder of openOf(shared)) {
    const record = liveRecord(shared, encoder)
    if (!record) continue
    if (count - record.submits <= STALE_AFTER_SUBMITS) return false
    if (reportedStale.has(encoder)) continue
    reportedStale.add(encoder)
    return true
  }
  return false
}

/** A session's dispose, after its last submit: its own open encoders are dropped (their releases run, their commits never do), then everything it retired goes, whatever another session holds open — no other session names what it made —, and with it everything no open encoder holds; the other sessions of the shared device keep their encoders and what waits for them. Every step runs though an earlier one threw; the first error is thrown once all ran. */
export function destroyAllRetired(device: GPUDevice) {
  const shared = sharedGpuDevice(device),
    steps: (() => void)[] = []
  for (const encoder of openOf(shared))
    if (made.get(encoder)?.session === device) steps.push(() => dropSubmitted(encoder))
  steps.push(() => destroyUnheld(shared, device))
  runAll(steps)
}

/** What an encoder's passes advanced (a history, a kept surface), run once that encoder is submitted. */
const afterSubmit = new WeakMap<GPUCommandEncoder, (() => void)[]>()

/** The commits given the encoder submitted (`commitEncoderOnSubmit`), run after those that are not. */
const afterSubmitOf = new WeakMap<GPUCommandEncoder, ((encoder: GPUCommandEncoder) => void)[]>()

/** What is released once an encoder is settled, submitted or dropped. */
const afterSettle = new WeakMap<GPUCommandEncoder, (() => void)[]>()

/** `action` joins the list `lists` keeps for `encoder`. */
function enlist<A>(lists: WeakMap<GPUCommandEncoder, A[]>, encoder: GPUCommandEncoder, action: A) {
  const list = lists.get(encoder)
  if (list) list.push(action)
  else lists.set(encoder, [action])
}

/**
 * THE COMMIT OF AN ENCODER: `commit` runs right after the `queue.submit` of `encoder`
 * (`commitSubmitted`) and never if the encoder is dropped (`dropSubmitted`). Tied to the encoder that
 * carried the work, not to the device's next submit: an image encoded then dropped, or a view's
 * image submitted beside it, leaves what the passes advanced as it was.
 */
export function commitOnSubmit(encoder: GPUCommandEncoder, commit: () => void) {
  enlist(afterSubmit, encoder, commit)
}

/** `commit` runs as `commitOnSubmit`'s, given the encoder submitted: a state that commits every
 *  image keeps one function, what each encoder wrote kept by encoder — no closure an image, and
 *  whatever order its images are submitted in. */
export function commitEncoderOnSubmit(
  encoder: GPUCommandEncoder,
  commit: (encoder: GPUCommandEncoder) => void,
) {
  enlist(afterSubmitOf, encoder, commit)
}

/** `release` runs once `encoder` is settled (at once if it already is): right after its `queue.submit` (`commitSubmitted`) or when it is dropped unsubmitted (`dropSubmitted`). */
export function onSettled(encoder: GPUCommandEncoder, release: () => void) {
  if (settledEncoders.has(encoder)) release()
  else enlist(afterSettle, encoder, release)
}

/** The error `run` threw, if it threw. */
export function attempt(run: () => void): { error: unknown } | undefined {
  try {
    run()
  } catch (error) {
    return { error }
  }
}

/** Every commit of `commits` given `encoder`, even after one threw: the first error, none when none threw. */
function commitAll(
  commits: readonly ((encoder: GPUCommandEncoder) => void)[],
  encoder: GPUCommandEncoder,
) {
  let failed: { error: unknown } | undefined
  for (const commit of commits) {
    try {
      commit(encoder)
    } catch (error) {
      failed ??= { error }
    }
  }
  return failed
}

/** Runs every action of `actions`, even after one threw: the first error, none when none threw. */
function firstError(actions: readonly (() => void)[]) {
  let failed: { error: unknown } | undefined
  for (const action of actions) {
    const result = attempt(action)
    failed ??= result
  }
  return failed
}

/** Runs every action of `actions`, even after one threw; the first error is thrown once all ran. */
export function runAll(actions: readonly (() => void)[]) {
  const failed = firstError(actions)
  if (failed) throw failed.error
}

/** The encoder is settled: it leaves the open set and its releases run, as does any asked after;
 *  the first error of its releases, none when none threw. */
function settle(encoder: GPUCommandEncoder) {
  settledEncoders.add(encoder)
  made.get(encoder)?.open.delete(encoder)
  const releases = afterSettle.get(encoder)
  afterSettle.delete(encoder)
  return releases && firstError(releases)
}

/** After the `queue.submit` of `encoder`: its commits run, each though another threw — first those given no encoder (`commitOnSubmit`) in the order they were asked, then those given it (`commitEncoderOnSubmit`) in theirs —; the encoder settles whatever they did; the first error of the commits, else of the settle, is thrown once both ran. */
export function commitSubmitted(encoder: GPUCommandEncoder) {
  submittedEncoders.add(encoder)
  const commits = afterSubmit.get(encoder),
    commitsOf = afterSubmitOf.get(encoder)
  afterSubmit.delete(encoder)
  afterSubmitOf.delete(encoder)
  const failed = commits && firstError(commits)
  const failedOf = commitsOf && commitAll(commitsOf, encoder)
  const settleFailed = settle(encoder)
  const first = failed ?? failedOf ?? settleFailed
  if (first) throw first.error
}

/** `encoder` is dropped unsubmitted: its commits never run. */
export function dropSubmitted(encoder: GPUCommandEncoder) {
  afterSubmit.delete(encoder)
  afterSubmitOf.delete(encoder)
  const failed = settle(encoder)
  if (failed) throw failed.error
}

/**
 * THE SUBMIT OF AN ENCODER: finishes `encoder` and submits it on `device`. True when the queue took
 * the commands; false when a released session's queue took nothing (it ran none). An encoder the
 * queue did not take, or whose finish or submit threw, is dropped: its
 * commits never run and its releases are not kept. The caller commits a submitted one (`commitSubmitted`).
 * An encoder already settled (submitted or dropped) is refused, `onSettled` told: it carries nothing any more.
 */
export function submitCommands(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  onSettledRefusal?: () => void,
) {
  if (settledEncoders.has(encoder)) {
    onSettledRefusal?.()
    return false
  }
  const submitsBefore = queueSubmits(device)
  let reached = false
  try {
    device.queue.submit([encoder.finish()])
    // A released session's queue takes nothing: its count stands, and the commands never ran.
    reached = submitsBefore === undefined || queueSubmits(device) !== submitsBefore
  } finally {
    if (!reached) dropSubmitted(encoder)
  }
  return reached
}
