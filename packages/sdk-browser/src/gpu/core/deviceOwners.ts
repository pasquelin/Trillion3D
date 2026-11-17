import { sessionHandle, sessionTag, tagsIn } from './sessionHandle.ts'
import { log } from '../../diagnostic/events/log.ts'
import { oncePerDevice } from './oncePerDevice.ts'
import { holdDeviceTenure } from './deviceTenure.ts'

/**
 * Who owns an error on a device that outlives its sessions.
 *
 * A world keeps one device and reopens its session on it. Each session claims the device and
 * creates through its own handle (`sessionHandle.ts`), which `release` makes inert: from then on,
 * the closed session creates, writes and submits nothing, so it raises no new error.
 *
 * What it submitted before still runs, and `uncapturederror` carries no owner; the label does: an
 * implementation uses it "to identify the underlying internal object" in its messages (it writes
 * `[Buffer "label"]`), and the handle joins the session's tag to every label. One listener per
 * device reads the tags an error names:
 * - an error that names a live claim's object goes to that claim;
 * - one that names only closed claims' objects is a warning on the console, and a
 *   `closedError` to the live claims — to the next claim when none is live (the last one kept);
 * - one that names none — the page's own work on its device, a canvas configured on the device
 *   itself — is no claim's: a warning on the console and an `unownedError` to the live claims,
 *   which abandons none. Several worlds draw on one device: an error none of them owns never
 *   darkens them all, the device not being lost. What a session's own work did on such an error
 *   names that work (its encoder, its submit), and is that session's.
 * Out of memory is reported as such (`GPUOutOfMemoryError`). `device.lost` is listened to once
 * per device and reaches the claims still live, or a later claim at once. Nothing here runs per
 * frame: only on an error, a claim or a release.
 */
type GpuDeviceOwner = {
  error(message: string, reason: GpuErrorReason): void
  closedError(message: string): void
  unownedError(message: string, reason: GpuErrorReason): void
  lost(info: GpuDeviceLoss): void
}
type GpuErrorReason = 'uncaptured-error' | 'out-of-memory'
type GpuDeviceLoss = { reason: string; message: string }

/** What an owner holds: its handle on the device; `close` once its session is closed — its errors
 *  no longer reach it, its handle is inert —, and `release` once nothing of the session runs any
 *  more, which closes it too and lets go the device's tenure (`deviceTenure.ts`). */
export type GpuDeviceClaim = {
  readonly tag: string
  readonly device: GPUDevice
  close(): void
  release(): void
}

type Registry = { owners: Map<number, GpuDeviceOwner>; loss?: GpuDeviceLoss; pending?: string }
/** The devices that were lost, by their `lost` promise: a session's handle (`sessionHandle.ts`) shares its device's, so the handle and the device answer alike. */
const losses = new WeakSet<object>()

/** Whether `device`, or the handle of a session on it, was lost: heard by the one listener of the device (`claimGpuDevice`), so a device nobody claimed is never said lost. What it refused is then refused for good. */
export const deviceLost = (device: GPUDevice) =>
  typeof device.lost === 'object' && losses.has(device.lost)

/** Each device's signal of its loss, by its `lost` promise (`lostSignal`): aborted by the device's
 *  one listener (`registryOf`), as `losses` is filled. */
const lossSignals = new WeakMap<object, AbortController>()
/** A signal that never aborts: a device that says no loss. */
const NEVER = new AbortController().signal

/** A signal aborted once `device`, or the device behind a session's handle, is lost, as `deviceLost`
 *  says it: what a wait a loss ends listens to, and leaves once over — one per device, whatever the
 *  waits. */
export function lostSignal(device: GPUDevice) {
  const { lost } = device
  if (typeof lost !== 'object') return NEVER
  let loss = lossSignals.get(lost)
  if (!loss) {
    lossSignals.set(lost, (loss = new AbortController()))
    if (losses.has(lost)) loss.abort()
  }
  return loss.signal
}
/** One sequence for every device: a tag never names two claims. */
let lastId = 0

const outOfMemory = (error: unknown) => error instanceof GPUOutOfMemoryError

/** `error` to the claims it names (`claimGpuDevice` says how). */
function routeError(entry: Registry, error: GPUError) {
  const message = String(error.message)
  const reason: GpuErrorReason = outOfMemory(error) ? 'out-of-memory' : 'uncaptured-error'
  const named = tagsIn(message)
  const live = named.filter((id) => entry.owners.has(id))
  // Each claim once, however many of its objects the message names.
  for (const [id, owner] of entry.owners) if (live.includes(id)) owner.error(message, reason)
  if (live.length > 0) return
  if (named.length === 0) {
    log.warn(`WebGPU error naming no session, none abandoned: ${message}`)
    for (const owner of entry.owners.values()) owner.unownedError(message, reason)
    return
  }
  log.warn(`WebGPU error of a closed session, not the live one's: ${message}`)
  if (entry.owners.size === 0) entry.pending = message
  for (const owner of entry.owners.values()) owner.closedError(message)
}

/** The registry of `device`, its one error listener and its loss heard: made at its first claim,
 *  in a scope of its own — the listeners live as long as the device, and a scope they shared with
 *  that claim would hold its session's handle, and all it made, as long. */
const registryOf = oncePerDevice((device: GPUDevice) => {
  const entry: Registry = { owners: new Map() }
  device.addEventListener?.('uncapturederror', ({ error }) => routeError(entry, error))
  const lost = (loss: GpuDeviceLoss) => {
    entry.loss = loss
    losses.add(device.lost)
    lossSignals.get(device.lost)?.abort()
    for (const owner of entry.owners.values()) owner.lost(loss)
  }
  device.lost.then(
    (info) => lost({ reason: info.reason, message: info.message }),
    (error) => lost({ reason: 'unknown', message: String(error) }),
  )
  return entry
})

/** Claims `device` for one session: its errors and the device's loss reach `owner` until `close`
 *  (or `release`), and the session creates through `claim.device`; the device's tenure is held
 *  until `release`, so a stand-in a closed session's work still asks — a preparation running on —
 *  is made in a tenure held and ended, never in one nobody holds. A first claim on a device already
 *  lost hears of it when `device.lost` settles, a microtask later; a later one before this returns. */
export function claimGpuDevice(device: GPUDevice, owner: GpuDeviceOwner): GpuDeviceClaim {
  const registry = registryOf(device)
  const id = ++lastId,
    tag = sessionTag(id),
    handle = sessionHandle(device, tag),
    { owners } = registry
  owners.set(id, owner)
  // The session holds the device's tenure: the stand-ins its passes bind outlive it while another
  // holds it (`deviceTenure.ts`).
  const tenure = holdDeviceTenure(device)
  if (registry.loss) owner.lost(registry.loss)
  if (registry.pending !== undefined) owner.closedError(registry.pending)
  registry.pending = undefined
  const close = () => {
    owners.delete(id)
    handle.release()
  }
  return {
    tag,
    device: handle.device,
    close,
    release() {
      close()
      tenure()
    },
  }
}
