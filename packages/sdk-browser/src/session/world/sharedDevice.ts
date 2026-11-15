import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { pageDeviceLost } from '../../api/capability/capabilities.ts'
import { later } from '../../frame/scheduling.ts'
import { holdWorldDevice } from './device.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { holdDeviceTenure } from '../../gpu/core/deviceTenure.ts'

/** What a world draws with: the device granted (`gpuDevice`, `undefined` while another is asked),
 *  the first grant (`ready`) and the one asked last (`pending`), a session opened on it (`opened`),
 *  and the world's release of it (`dispose`). */
export type WorldDevice = ReturnType<typeof holdWorldDevice>

/** The engine's device and the worlds drawing on it, each told of a loss; `refused` once the grant
 *  asked last was refused, for good: the next world asks a device anew. */
type SharedDevice = {
  held: WorldDevice
  worlds: Set<{ regranted: (lostAt: number) => void }>
  refused: boolean
}

/** The device the engine hands out: none before the first world, none once the last is gone. */
let current: SharedDevice | undefined

/** `shared`'s grant `asked`, watched: refused, no later world is handed this device. */
const watchGrant = (shared: SharedDevice, asked: Promise<void>) =>
  void asked.catch(() => void (shared.refused = true))

/** The device the engine hands out now, asked anew where none is or the last was refused. */
function sharedDevice(hold: (told: (lostAt: number) => void) => WorldDevice) {
  if (current && !current.refused) return current
  const worlds: SharedDevice['worlds'] = new Set()
  const shared: SharedDevice = {
    worlds,
    refused: false,
    // A loss reaches every world on the device, once the grant it asks next is in place.
    held: hold((lostAt) => {
      watchGrant(shared, shared.held.pending)
      for (const world of [...worlds]) world.regranted(lostAt)
    }),
  }
  watchGrant(shared, shared.held.ready)
  return (current = shared)
}

/** @internal
 * THE ENGINE'S ONE DEVICE FOR EVERY WORLD THAT NAMES NONE, as the reference renders every
 * viewport of a process with one device: the first world asks it (`holdWorldDevice`), every later
 * one draws on it — each with its own sessions, scene, sky, exposure, display curve and controls,
 * each session's allocations its own (`../../gpu/core/sessionHandle.ts`), given back with it —,
 * and the last one disposed gives it back. A loss reaches every world on it: each reopens on the
 * next device granted, after the one wait (`REGRANT_WAITS_MS`). A device refused for good
 * (`WEBGPU_UNAVAILABLE`, `webgpuLost`) is handed to no later world, which asks one anew. `hold`
 * stands for the engine's holder.
 */
export function shareWorldDevice(
  regranted: (lostAt: number) => void,
  hold: (told: (lostAt: number) => void) => WorldDevice = holdWorldDevice,
): WorldDevice {
  const shared = sharedDevice(hold),
    { held } = shared,
    world = { regranted }
  shared.worlds.add(world)
  return {
    ready: held.ready,
    get pending() {
      return held.pending
    },
    get gpuDevice() {
      return held.gpuDevice
    },
    opened: () => held.opened(),
    dispose() {
      if (!shared.worlds.delete(world) || shared.worlds.size > 0) return
      held.dispose()
      if (current === shared) current = undefined
    },
  }
}

/** @internal
 * A device the page hands its worlds (`WorldOptions.device`): each draws on it, every world given
 * it shares it, and none destroys it — the page does. Lost, or destroyed by the page, no other is
 * asked in the page's place: each world is told, closes, and fails by name (`pageDeviceLost`); the
 * page asks for another and creates its worlds on it. `now` stands for the machine's clock.
 *
 * The page's device outlives its worlds — an editor makes preview worlds on its own long-lived
 * device —: one listener the device keeps hears its loss for every world on it (`pageHearers`), and
 * a world disposed takes its hearer off, so nothing of it, its runtime or its scene stays
 * reachable from the device.
 */
export function pageWorldDevice(
  device: GPUDevice,
  regranted: (lostAt: number) => void,
  now: () => number = cpuNow,
): WorldDevice {
  let gpuDevice: GPUDevice | undefined = device,
    pending = Promise.resolve(),
    told: ((lostAt: number) => void) | undefined = regranted
  const ready = pending,
    page = pageHearers(device),
    { hearers } = page
  const hear = (info: GPUDeviceLostInfo) => {
    hearers.delete(hear)
    const at = now()
    gpuDevice = undefined
    pending = Promise.reject(pageDeviceLost(info.message))
    // A refusal is the reopened session's to report, never an unhandled rejection.
    pending.catch(() => {})
    // After the sessions' own hearing of the loss, as the engine's device tells them.
    later(() => told?.(at), 0)
  }
  // A world opened on a device already lost is told at once, as those drawing on it were.
  if (page.lost) hear(page.lost)
  else hearers.add(hear)
  // The world holds the device's tenure across its sessions: a page hidden a while, its session
  // closed and opened again, finds the stand-ins as they were (`deviceTenure.ts`).
  const tenure = holdDeviceTenure(device)
  return {
    ready,
    get pending() {
      return pending
    },
    get gpuDevice() {
      return gpuDevice
    },
    opened() {},
    dispose() {
      told = undefined
      hearers.delete(hear)
      tenure()
    },
  }
}

/** The worlds drawing on each page device, heard lost by one listener the device keeps, and its
 *  loss once heard, for the worlds opened on it after. */
const pageHearers = oncePerDevice((device: GPUDevice) => {
  const page = {
    hearers: new Set<(info: GPUDeviceLostInfo) => void>(),
    lost: undefined as GPUDeviceLostInfo | undefined,
  }
  void device.lost.then((info) => {
    page.lost = info
    for (const hear of [...page.hearers]) hear(info)
  })
  return page
})

/** The device of a world: the page's (`pageWorldDevice`), else the engine's one
 *  (`shareWorldDevice`). */
export const worldDevice = (given: GPUDevice | undefined, regranted: (lostAt: number) => void) =>
  given ? pageWorldDevice(given, regranted) : shareWorldDevice(regranted)
