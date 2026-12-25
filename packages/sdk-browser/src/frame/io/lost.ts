import { claimGpuDevice } from '../../gpu/core/deviceOwners.ts'
import { gpuDeviceLedgerOf } from '../../gpu/core/deviceLedger.ts'
import { heaviestLabels } from '../../gpu/core/ledgerBooks.ts'
import { retireBacklog } from '../../gpu/core/frameRetire.ts'
import { MIB } from '../../../../math/src/constants.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { log } from '../../diagnostic/events/log.ts'

/** Bytes as MiB, one decimal. */
const mib = (bytes: number) => `${(bytes / MIB).toFixed(1)} MiB`

/**
 * What the GPU held when `device` was lost: the bytes the session's ledger counts (its own and the
 * device's shared ones; the other worlds drawing on the device say theirs) and in how many
 * resources, its heaviest labels (`heaviestLabels`), and what waits on the device's retire list
 * (`retireBacklog`) — one encoder held open holds it all — so a loss to the GPU's memory names
 * what filled it; `null` without a ledger.
 */
function memoryAtLoss(device: GPUDevice | undefined) {
  if (!device) return null
  const ledger = gpuDeviceLedgerOf(device)?.snapshot()
  if (!ledger) return null
  return {
    bytes: ledger.bytes,
    live: ledger.live,
    largest: heaviestLabels(ledger),
    ...retireBacklog(device),
  }
}

/** `memory` as the console says it. */
const memoryText = (memory: NonNullable<ReturnType<typeof memoryAtLoss>>) =>
  `GPU memory at the loss: ${mib(memory.bytes)} in ${memory.live} resources; largest: ${memory.largest
    .map(([label, bytes]) => `${label} ${mib(bytes)}`)
    .join(', ')}; retired, not yet destroyed: ${memory.retired}; encoders open: ${memory.open}${
    memory.oldestOpenSubmits === null ? '' : ` (the oldest for ${memory.oldestOpenSubmits} submits)`
  }; encoders of closed sessions never settled: ${memory.orphaned}`

/** What the GPU held at the loss, said on the console; `null` where it could not be read — never in
 *  the way of the loss's own announcement, nor lost to a failure to say it. */
function sayMemoryAtLoss(device: GPUDevice | undefined) {
  let memory: ReturnType<typeof memoryAtLoss> = null
  try {
    memory = memoryAtLoss(device)
    if (memory) log.error(memoryText(memory))
  } catch {
    // Read or not, what was read is announced.
  }
  return memory
}

/**
 * The one place that declares the device lost, whatever reported it — the device's own `lost`
 * promise, an uncaptured error, a residency read that failed on it, or `dispose`.
 *
 * Everything a lost device leaves behind is older than the device — its resident pages, its
 * colour target, the image it presented — and the two things a consumer could still read are
 * withdrawn here, before any call raises `WEBGPU_LOST` and before the loss is announced:
 *
 * - the presented surface: its context is unconfigured, which replaces the drawing buffer with
 *   a transparent black image, and the presenter is dropped so `presentedSurface` no longer
 *   publishes the canvas — a host composing from it draws as for an engine without one, and a
 *   host canvas the engine presented into goes blank rather than keeping a stale frame — save a
 *   world's, which keeps its image until the session reopened on it draws (`canvasHandover.ts`);
 * - the held frame: `frameHeld` is cleared, so nothing redisplays the target as this frame, and
 *   `besideAwaited`: no view beside has an image to come.
 *
 * Then, given a cause, the loss is announced once under `gpu-device-lost` with
 * `code: 'WEBGPU_LOST'` and what the GPU held (`memoryAtLoss`), and on the console, since a canvas
 * gone blank says nothing by itself: a host that reacts to it by drawing already finds nothing
 * stale. The cause stays in every frame's metrics (`gpuDeviceLost`). A dispose gives no cause: it
 * withdraws the same things and announces nothing. Returns true the first time only; the later
 * causes change nothing.
 */
export function markWebgpuLost(
  rt: Pick<WebgpuPagesRuntime, 'run' | 'gpu' | 'diag'>,
  cause?: { reason: string; message: string },
) {
  const { run, gpu, diag } = rt
  if (run.lost) return false
  run.lost = true
  run.frameHeld = false
  run.besideAwaited = false
  gpu.presenter?.dispose()
  gpu.presenter = undefined
  if (!cause) return true
  run.lostCause = `${cause.reason}: ${cause.message}`
  log.error(`WebGPU device lost (${cause.reason}): ${cause.message}`)
  diag.engineDiagnostic('gpu-device-lost', 'WebGPU device lost', {
    code: 'WEBGPU_LOST',
    ...cause,
    memory: sayMemoryAtLoss(gpu.device),
  })
  return true
}

/**
 * Claims `device` for the backend (`gpu/core/deviceOwners.ts`). An uncaptured error of its own
 * abandons the device: what follows would draw on a state no one knows, so it is reported once,
 * as the loss it is, with the error's text — reason `uncaptured-error`, or `out-of-memory`. An
 * error of a closed session is not its own: said under `gpu-closed-session-error`, as a warning;
 * nor is one that names no session — the page's own on its device, say —: said under
 * `gpu-unowned-error`, as a warning, with its reason. Neither abandons the device.
 */
export function claimWebgpuDevice(
  rt: Pick<WebgpuPagesRuntime, 'run' | 'gpu' | 'diag'>,
  device: GPUDevice,
) {
  return claimGpuDevice(device, {
    error: (message, reason) => markWebgpuLost(rt, { reason, message }),
    closedError: (message) =>
      rt.diag.engineDiagnostic('gpu-closed-session-error', 'WebGPU error of a closed session', {
        kind: 'warning',
        message,
      }),
    unownedError: (message, reason) =>
      rt.diag.engineDiagnostic('gpu-unowned-error', 'WebGPU error naming no session', {
        kind: 'warning',
        reason,
        message,
      }),
    lost: (info) => {
      if (!markWebgpuLost(rt, info)) deviceCauseAfter(rt, info)
    },
  })
}

/**
 * The device's own loss, heard after an error of its own already abandoned it: the error names
 * what failed first — a canvas texture the browser made invalid, say —, the device why it is gone
 * — the browser dropped its GPU instance. Both are kept in the metrics and the second is said on
 * the console, never dropped. A device destroyed after a dispose, or on purpose, adds nothing.
 */
function deviceCauseAfter(
  rt: Pick<WebgpuPagesRuntime, 'run'>,
  { reason, message }: { reason: string; message: string },
) {
  const { run } = rt
  if (!run.lostCause || reason === 'destroyed') return
  run.lostCause += `; then the device, ${reason}: ${message}`
  log.error(`WebGPU device lost after the error (${reason}): ${message}`)
}

/** A session lost or released: what it asked is never a refusal. */
export const stopped = (rt: Pick<WebgpuPagesRuntime, 'run' | 'signal'>) =>
  rt.run.lost || rt.signal.aborted

/** A preparation stops once the backend is closed (`AbortError`: cancelled) or its device lost. */
export function throwIfStopped(rt: Pick<WebgpuPagesRuntime, 'run' | 'signal'>) {
  rt.signal.throwIfAborted()
  if (rt.run.lost) throw new Error('WEBGPU_LOST')
}
