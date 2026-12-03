import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { log } from '../../diagnostic/events/log.ts'
import { probeWorldDevice } from '../../api/capability/worldReady.ts'
import { webgpuLost } from '../../api/capability/capabilities.ts'
import { later } from '../../frame/scheduling.ts'
import { holdDeviceTenure } from '../../gpu/core/deviceTenure.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'

/**
 * @internal The waits before a device is asked for again after each loss in a row, ms: the GPU's memory has
 * time to come back (other pages, the driver), and a world whose scene the GPU cannot hold stops
 * asking after the last, rather than reallocate it in a loop.
 */
export const REGRANT_WAITS_MS = [1_000, 4_000, 16_000] as const
/** @internal A session that drew this long on its device, ms, held its scene: a loss after it starts the
 *  count again. */
export const STEADY_MS = 60_000

/** The clock a world's device keeps: `now`, ms, and `wait` for `ms` — never settled once `signal`
 *  aborts (the world disposed), its timer cleared. */
export interface DeviceClock {
  now(): number
  wait(ms: number, signal: AbortSignal): Promise<void>
}

const MACHINE_CLOCK: DeviceClock = {
  now: cpuNow,
  // A timer that holds no Node process open (a bench's world lost its device).
  wait: (ms, signal) =>
    new Promise((done) => {
      const timer = later(done, ms)
      signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
    }),
}

/** The grant asked after the `losses`-th loss in a row, for `message`: the next device after its
 *  wait (`REGRANT_WAITS_MS`), or none past the last — the world fails by name (`webgpuLost`). */
function regrant(losses: number, message: string, wait: (ms: number) => Promise<void>) {
  const waitMs = REGRANT_WAITS_MS[losses - 1]
  if (waitMs === undefined) {
    log.warn('World GPU device lost again, not asked for again:', message)
    return Promise.reject(webgpuLost(losses, message))
  }
  log.warn(`World GPU device lost, asking for another in ${waitMs / 1000} s:`, message)
  return wait(waitMs)
}

/** What a world's device holds across its grants (`holdWorldDevice`): who hears a regrant, the
 *  machine's grant and time, the world's disposal, the device and its tenure, the losses in a row,
 *  and the grant asked last. */
type HeldDevice = {
  readonly regranted: (lostAt: number) => void
  readonly probe: () => Promise<GPUDevice>
  readonly clock: DeviceClock
  readonly disposal: AbortController
  gpuDevice: GPUDevice | undefined
  losses: number
  /** The device granted, or a session last opened on it; a loss soon after asked too much. */
  since: number
  /** The world holds the granted device's tenure across its sessions (`deviceTenure.ts`). */
  tenure: (() => void) | undefined
  pending: Promise<void>
  /** No world draws on the device (`rest`): what a loss meanwhile tells, instead of asking another. */
  resting: (() => void) | undefined
}

/** Whether the world that holds `h` was disposed. */
const disposed = (h: HeldDevice) => h.disposal.signal.aborted

/** A device asked of the machine and held, its loss heard (`lost`). */
function grant(h: HeldDevice): Promise<void> {
  return h.probe().then((granted) => {
    // A world disposed while its device was asked for keeps nothing it was granted.
    if (disposed(h)) return granted.destroy()
    h.gpuDevice = granted
    // A device granted while no world draws on it (`rest`) begins no tenure: the next does.
    h.tenure = h.resting ? undefined : holdDeviceTenure(granted)
    h.since = h.clock.now()
    void granted.lost.then((info) => {
      if (disposed(h) || info.reason === 'destroyed' || h.gpuDevice !== granted) return
      if (h.resting) return h.resting()
      lost(h, granted, info.message)
    })
  })
}

/** `granted` lost for `message`: given back now (not once its objects are collected), the next
 *  asked after its wait or none, the session told. */
function lost(h: HeldDevice, granted: GPUDevice, message: string) {
  const at = h.clock.now()
  h.gpuDevice = undefined
  h.tenure?.()
  granted.destroy()
  h.losses = at - h.since < STEADY_MS ? h.losses + 1 : 1
  const wait = (ms: number) => h.clock.wait(ms, h.disposal.signal)
  h.pending = regrant(h.losses, message, wait).then(() => grant(h))
  // A refusal is the reopened session's to report, never an unhandled rejection.
  h.pending.catch(() => {})
  // After the session's own hearing of the loss (a reaction on `lost` registered after this
  // one), which announces it: closed first, it would hear nothing.
  later(() => disposed(h) || h.regranted(at), 0)
}

/**
 * The engine's WebGPU device, held while a world draws on it (`shareWorldDevice`, every world of
 * the page sharing it), and a while after the last (`rest`, `resume`): every session of those
 * worlds draws on it. A device
 * lost for any reason but its own `destroy` — a driver reset, a GPU process restarted, the GPU's
 * memory spent — is destroyed at once, so its memory comes back before anything is asked again;
 * `regranted` is told when, once the sessions heard the loss themselves (`claimWebgpuDevice`, which
 * says it): they close, and their reopen waits on `pending`. The next device is asked after a
 * wait that grows with each loss in a row (`REGRANT_WAITS_MS`; a session that drew `STEADY_MS`
 * since it `opened` starts the count again), the way the first one was (`probeWorldDevice`); the
 * reopen's notice measures the recovery from the loss, with the
 * pages the world's cache kept (`reopen.ts`). A machine that grants none any more fails that grant
 * by name (`WEBGPU_UNAVAILABLE`); a device lost once more after the last wait asks for none and
 * fails by name (`webgpuLost`). `ready` settles with the first grant, `pending` with the one
 * asked last. `probe` stands for the machine's own, `clock` for its time.
 */
export function holdWorldDevice(
  regranted: (lostAt: number) => void,
  probe: () => Promise<GPUDevice> = probeWorldDevice,
  clock: DeviceClock = MACHINE_CLOCK,
) {
  const h: HeldDevice = {
    regranted,
    probe,
    clock,
    disposal: new AbortController(),
    gpuDevice: undefined,
    losses: 0,
    since: 0,
    tenure: undefined,
    pending: undefined as unknown as Promise<void>,
    resting: undefined,
  }
  h.pending = grant(h)
  // A refusal is the world's `ready` to report, never an unhandled rejection.
  h.pending.catch(() => {})
  return {
    ready: h.pending,
    /** The grant asked last: a session opens once it settles, never in a device's absence. */
    get pending() {
      return h.pending
    },
    /** The device every session opens on, `undefined` while one is asked again. */
    get gpuDevice() {
      return h.gpuDevice
    },
    /** A session opened on the device: a loss within `STEADY_MS` of it counts in a row. */
    opened() {
      h.since = clock.now()
    },
    /** No world draws on the device any more: its tenure ends — every buffer and texture made in
     *  it destroyed —, the device and the pipelines it keeps (`pipelineCache.ts`) stay for the next
     *  world (`resume`). A loss meanwhile asks no other device: `lostMeanwhile` is told. */
    rest(lostMeanwhile: () => void) {
      h.resting = lostMeanwhile
      h.tenure?.()
      h.tenure = undefined
    },
    /** A world draws on the device again: it holds a tenure anew, its losses counted afresh. */
    resume() {
      h.resting = undefined
      h.losses = 0
      if (h.gpuDevice) h.tenure ??= holdDeviceTenure(h.gpuDevice)
    },
    /** Gives the device back and stops a wait for the next; a grant pending, once it arrives. */
    dispose() {
      h.disposal.abort(ABANDONED)
      h.tenure?.()
      h.gpuDevice?.destroy()
    },
  }
}
