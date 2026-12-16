import { gpuFeaturesOff } from '../../gpu/core/gpuCaps.ts'
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { pageDeviceLost } from '../../api/capability/capabilities.ts'
import { later } from '../../frame/scheduling.ts'
import { holdWorldDevice } from './device.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { holdDeviceTenure } from '../../gpu/core/deviceTenure.ts'
import { LINGER_MS } from '../../gpu/core/pipelineCache.ts'
import { pageHidden } from './pageLeave.ts'

/** What a world draws with: the device granted (`gpuDevice`, `undefined` while another is asked),
 *  the first grant (`ready`) and the one asked last (`pending`), a session opened on it (`opened`),
 *  and the world's release of it (`dispose`). */
export type WorldDevice = Omit<HeldWorldDevice, 'rest' | 'resume'>
type HeldWorldDevice = ReturnType<typeof holdWorldDevice>

/** @internal How long the engine keeps its device once the last world drawing on it is disposed,
 *  ms, as long as a pipeline no module holds lingers (`LINGER_MS`): an editor that disposes its
 *  world and makes the next one — a scene changed — finds the device and every pipeline compiled on
 *  it, its first image drawn with no program compiled again. Its page hidden, no wait. */
export const DEVICE_REST_MS = LINGER_MS

/** The engine's device and the worlds drawing on it, each told of a loss; `refused` once the grant
 *  asked last was refused, for good: the next world asks a device anew; `wake` while no world
 *  draws on it, which ends its rest (`restDevice`); `kept` while that rest has no end but a world
 *  or the page hidden (`keepWorldDevice`); `preparing`, the preparations in flight on it, each
 *  holding it as a world does. */
type SharedDevice = {
  held: HeldWorldDevice
  /** The features the page's address named off when it was asked (`trillion3dGpuFeaturesOff`). */
  off: string
  worlds: Set<{ regranted: (lostAt: number) => void }>
  refused: boolean
  wake: (() => void) | undefined
  kept: boolean
  preparing: number
}

/** The device the engine hands out: none before the first world, none once the last is gone. */
let current: SharedDevice | undefined

/** `shared`'s grant `asked`, watched: refused, no later world is handed this device. */
const watchGrant = (shared: SharedDevice, asked: Promise<void>) =>
  void asked.catch(() => void (shared.refused = true))

/** The features the page's address names off now (`gpuFeaturesOff`), as one key. */
const featuresOff = () => gpuFeaturesOff().join(',')

/** The device the engine hands out, where one is, was not refused, and was asked under the features
 *  the address names off now: one asked under another switch is no world's to take. */
const liveDevice = () =>
  current && !current.refused && current.off === featuresOff() ? current : undefined

/** The device the engine hands out now, asked anew where none is or the last was refused. */
function sharedDevice(hold: (told: (lostAt: number) => void) => HeldWorldDevice) {
  const live = liveDevice()
  if (live) return wakeDevice(live)
  // One asked under another switch of features off: given back where no world draws on it, else left to its worlds;
  // one a preparation still runs on, given back once the last settles (`keepWorldDevice`'s `preparing`).
  if (current && !current.refused && current.worlds.size === 0 && current.preparing === 0)
    letGo(current)
  const worlds: SharedDevice['worlds'] = new Set()
  const shared: SharedDevice = {
    off: featuresOff(),
    worlds,
    refused: false,
    wake: undefined,
    kept: false,
    preparing: 0,
    // A loss reaches every world on the device, once the grant it asks next is in place.
    held: hold((lostAt) => {
      watchGrant(shared, shared.held.pending)
      for (const world of [...worlds]) world.regranted(lostAt)
    }),
  }
  watchGrant(shared, shared.held.ready)
  return (current = shared)
}

/** `shared` given back: its device destroyed, the next world asks one anew. */
function letGo(shared: SharedDevice) {
  shared.wake?.()
  shared.held.dispose()
  if (current === shared) current = undefined
}

/** `shared`, which no world draws on, rests (`rest`): its tenure ends now, the device and its
 *  pipelines are kept for the next world — `DEVICE_REST_MS`, or until a world takes it where it is
 *  `kept` —, given back at its end, as the page hides, or as the device is lost; a rest under way
 *  ends first. */
function restDevice(shared: SharedDevice, kept = false) {
  shared.wake?.()
  const doc = globalThis.document
  const hidden = () => pageHidden() && letGo(shared)
  const timer = kept ? undefined : later(() => letGo(shared), DEVICE_REST_MS)
  doc?.addEventListener('visibilitychange', hidden)
  shared.kept = kept
  shared.wake = () => {
    shared.wake = undefined
    shared.kept = false
    clearTimeout(timer)
    doc?.removeEventListener('visibilitychange', hidden)
  }
  shared.held.rest(() => letGo(shared))
}

/** `shared`, handed to a world: one made while it rests draws on its device, kept, its tenure held
 *  anew. */
function wakeDevice(shared: SharedDevice) {
  if (shared.wake) {
    shared.wake()
    shared.held.resume()
  }
  return shared
}

/**
 * THE ENGINE'S DEVICE KEPT FOR THE WORLD TO COME (`prepareEngine`): the device every world that
 * names none draws on, asked now where none is — or the one resting after the last world —, and
 * held as a resting one is (`restDevice`), its tenure over, with no end but the first world that
 * takes it or the page hidden: from then on the rules of `shareWorldDevice`. What a preparation
 * compiles on it is what that world finds made. None where a world draws on it already, or on a
 * page hidden. `key` is the same object for as long as this device is the engine's; `ready`
 * settles with its first grant; `preparing` holds the device while the preparation it is handed
 * runs: the last world disposed meanwhile rests it kept (`shareWorldDevice`), never given back
 * under it, and kept it stays once the preparation settled, as a prepared device is — until a
 * world takes it or the page hides. A world asked under another switch of features off meanwhile
 * asks a device of its own, this one given back once the last preparation on it settled. `hold` stands for the engine's holder.
 */
export function keepWorldDevice(
  hold: (told: (lostAt: number) => void) => HeldWorldDevice = holdWorldDevice,
) {
  const live = liveDevice()
  if (pageHidden() || (live && live.worlds.size > 0)) return undefined
  const shared = live ?? sharedDevice(hold)
  if (!shared.kept) restDevice(shared, true)
  const { held } = shared
  return {
    key: held as object,
    ready: held.ready,
    get gpuDevice() {
      return held.gpuDevice
    },
    preparing(settled: Promise<void>) {
      shared.preparing++
      void settled.finally(() => {
        // The engine's device is another now, asked under another switch: this one, no world on it, goes.
        if (--shared.preparing === 0 && current !== shared && shared.worlds.size === 0)
          letGo(shared)
      })
    },
  }
}

/** What a preparation holds on each device until a session opens on it (`holdUntilOpened`). */
const untilOpened = oncePerDevice((): (() => void)[] => [])

/** `release` called once a world opens a session on `device` — its first image's programs
 *  asked by then —, or never where the device goes first: what a preparation holds for that session
 *  (`prepareEngine`). */
export function holdUntilOpened(device: GPUDevice, release: () => void) {
  untilOpened(device).push(release)
}

/** How many releases wait for a session to open on `device` (`holdUntilOpened`).
 *  @internal */
export const heldUntilOpened = (device: GPUDevice) => untilOpened.known(device)?.length ?? 0

/** A session opened on `device`: what was held for it let go (`holdUntilOpened`). */
function openedOn(device: GPUDevice | undefined) {
  const held = device && untilOpened.known(device)
  if (!held) return
  untilOpened.forget(device)
  for (const release of held) release()
}

/** @internal
 * THE ENGINE'S ONE DEVICE FOR EVERY WORLD THAT NAMES NONE: the first world asks it
 * (`holdWorldDevice`), every later one draws on it — each with its own sessions, scene, sky, exposure, display curve and controls,
 * each session's allocations its own (`../../gpu/core/sessionHandle.ts`), given back with it —,
 * and the last one disposed ends its tenure — every buffer and texture made in it destroyed — and
 * gives the device back `DEVICE_REST_MS` later, or as its page hides: a world made meanwhile draws
 * on it, every pipeline compiled on it found made (`restDevice`); a device granted to no world
 * yet is given back at once. One the engine's preparation keeps (`keepWorldDevice`) is the one
 * the first world takes; the last world disposed while a preparation runs on it rests it kept. A
 * loss reaches every world on it: each reopens on the next device granted, after the one wait
 * (`REGRANT_WAITS_MS`). A device refused for good (`WEBGPU_UNAVAILABLE`, `webgpuLost`) is handed to
 * no later world, which asks one anew. `hold` stands for the engine's holder.
 */
export function shareWorldDevice(
  regranted: (lostAt: number) => void,
  hold: (told: (lostAt: number) => void) => HeldWorldDevice = holdWorldDevice,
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
    opened() {
      held.opened()
      openedOn(held.gpuDevice)
    },
    dispose() {
      if (!shared.worlds.delete(world) || shared.worlds.size > 0) return
      if (held.gpuDevice && !pageHidden() && current === shared)
        restDevice(shared, shared.preparing > 0)
      else letGo(shared)
    },
  }
}

/** @internal
 * A device the page hands its worlds (`WorldOptions.device`): each draws on it, every world given
 * it shares it, and none destroys it — the page does. Lost, or destroyed by the page, no other is
 * asked in the page's place: each world is told, closes, and fails by name (`pageDeviceLost`); the
 * page asks for another and creates its worlds on it. `now` stands for the machine's clock. A
 * preparation's world (`prepares`) opens no session a preparation holds pipelines for
 * (`holdUntilOpened`).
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
  prepares = false,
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
    opened: () => void (prepares || openedOn(device)),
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

/** Whether a world draws on the page's `device` (`pageWorldDevice`). */
export const pageDeviceDrawn = (device: GPUDevice) => !!pageHearers.known(device)?.hearers.size

/** The device of a world: the page's (`pageWorldDevice`), else the engine's one
 *  (`shareWorldDevice`); a preparation's world (`prepares`) is handed the device it prepares. */
export const worldDevice = (
  given: GPUDevice | undefined,
  regranted: (lostAt: number) => void,
  prepares = false,
) => (given ? pageWorldDevice(given, regranted, cpuNow, prepares) : shareWorldDevice(regranted))
