/**
 * THE TENURE OF A DEVICE: the time something holds it — a world's device holder
 * (`../../session/world/sharedDevice.ts`, `../../session/world/device.ts`), a session's claim
 * (`deviceOwners.ts`) —, counted by its holds. What every session on the device binds alike and
 * none writes after it is made — a stand-in — is made once in a tenure (`oncePerSharedDevice`), on
 * the device behind the session's handle: a session opened after another, or after its page was
 * hidden a while, makes none again; no session's ledger counts it, no session's close sweeps it.
 * The tenure's end, its last hold let go, destroys every buffer and texture made in it, so a device
 * a page keeps holds nothing of worlds it no longer draws. A tenure no one holds — a device used
 * without a claim, as a unit test's — lasts as long as the device. What a session writes or keeps
 * for itself is its own (`oncePerDevice`, on its handle); a pipeline or a layout is too.
 */
import { oncePerDevice, oncePerDeviceKey } from './oncePerDevice.ts'
import { deviceFace, sharedGpuDevice } from './sessionHandle.ts'

/** A tenure: its holds, the buffers and textures made in it its end destroys — one destroyed
 *  before by what made it leaves the list then, so nothing keeps it —, and its maker (`makerOf`). */
type Tenure = { holds: number; made: Set<{ destroy(): void }>; device: GPUDevice | undefined }

/** The tenure each device is in. */
const tenures = new WeakMap<GPUDevice, Tenure>()

/** The tenure `shared` — a device, no handle — is in, one begun where none is. */
function tenureAt(shared: GPUDevice) {
  let tenure = tenures.get(shared)
  if (!tenure) tenures.set(shared, (tenure = { holds: 0, made: new Set(), device: undefined }))
  return tenure
}

/** The device a tenure's stand-ins are made through: `shared` (`deviceFace`), every buffer and
 *  texture it creates — at once or later, by a value that keeps it — kept for the tenure's end,
 *  until destroyed before it (a copy's source, a stand-in replaced). Made once a tenure: a value
 *  made once on it (`oncePerDevice`) is made once in the tenure; a stand-in made of others, asking
 *  them through it, asks the same tenure (`sharedGpuDevice` answers `shared` for it). */
const makerOf = (shared: GPUDevice, tenure: Tenure): GPUDevice =>
  (tenure.device ??= keptFace(shared, tenure))

/** The face of `shared` whose buffers and textures `tenure` keeps for its end (`makerOf`). Apart
 *  from the lookup: a function whose arguments a closure captures makes their context at each
 *  call, so the lookup that finds the maker made — every stand-in asked at every image — would
 *  allocate one. */
function keptFace(shared: GPUDevice, tenure: Tenure): GPUDevice {
  const kept = (create: (descriptor: never) => { destroy(): void }) => (descriptor: never) => {
    const made = create.call(shared, descriptor)
    const destroy = made.destroy
    tenure.made.add(made)
    made.destroy = () => {
      tenure.made.delete(made)
      destroy.call(made)
    }
    return made
  }
  return deviceFace(shared, {
    createBuffer: kept(shared.createBuffer as never),
    createTexture: kept(shared.createTexture as never),
  })
}

/** The maker of the tenure the device behind `device` is in — a session's handle, a tenure's
 *  maker, or the device itself —, one begun where none is. */
function tenureMaker(device: GPUDevice) {
  const shared = sharedGpuDevice(device)
  return makerOf(shared, tenureAt(shared))
}

/** Holds the tenure of the device behind `device`; the returned release, called once, lets it go,
 *  and the last one ends it: what was made in it is destroyed, the next ask makes anew. */
export function holdDeviceTenure(device: GPUDevice) {
  const shared = sharedGpuDevice(device),
    tenure = tenureAt(shared)
  tenure.holds++
  let held = true
  return () => {
    if (!held) return
    held = false
    if (--tenure.holds > 0) return
    if (tenures.get(shared) === tenure) tenures.delete(shared)
    const made = [...tenure.made]
    tenure.made.clear()
    for (const each of made) each.destroy()
  }
}

/** `make`, run once in the tenure of the device behind `device` and kept for every session on it
 *  while it lasts, made on its maker (`oncePerDevice` on `makerOf`); `known` answers what the
 *  tenure the device is in now made, asking nothing. A call that finds its value made allocates
 *  nothing. */
export function oncePerSharedDevice<T>(make: (device: GPUDevice) => T) {
  const once = oncePerDevice(make)
  const known = (device: GPUDevice) => {
    const maker = tenures.get(sharedGpuDevice(device))?.device
    return maker && once.known(maker)
  }
  return Object.assign((device: GPUDevice) => once(tenureMaker(device)), { known })
}

/** `oncePerSharedDevice` for a value of each `key` — a format, a flag —, made once for each
 *  (`oncePerDeviceKey` on the tenure's maker). */
export function oncePerSharedDeviceKey<K, T>(make: (device: GPUDevice, key: K) => T) {
  const once = oncePerDeviceKey(make)
  return (device: GPUDevice, key: K) => once(tenureMaker(device), key)
}
