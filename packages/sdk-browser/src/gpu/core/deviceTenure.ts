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
import { sharedGpuDevice } from './sessionHandle.ts'

/** A tenure: its holds, and the buffers and textures made in it its end destroys — one destroyed
 *  before by what made it leaves the list then, so nothing keeps it. */
type Tenure = { holds: number; made: Set<{ destroy(): void }>; device: GPUDevice | undefined }

/** The tenure each device is in. */
const tenures = new WeakMap<GPUDevice, Tenure>()

/** The device each tenure's maker (`makerOf`) stands for: a stand-in made of others, asking them
 *  through the maker it was given, asks the same tenure. */
const makers = new WeakMap<GPUDevice, GPUDevice>()

/** The device behind `device` — a session's handle, a tenure's maker, or the device itself. */
const sharedOf = (device: GPUDevice) => makers.get(device) ?? sharedGpuDevice(device)

/** The tenure `shared` — a device, no handle — is in, one begun where none is. */
function tenureAt(shared: GPUDevice) {
  let tenure = tenures.get(shared)
  if (!tenure) tenures.set(shared, (tenure = { holds: 0, made: new Set(), device: undefined }))
  return tenure
}

/** The device a tenure's stand-ins are made through: `shared`, every buffer and texture it creates
 *  — at once or later, by a value that keeps it — kept for the tenure's end, until destroyed before
 *  it (a copy's source, a stand-in replaced). Made once a tenure. */
function makerOf(shared: GPUDevice, tenure: Tenure): GPUDevice {
  if (tenure.device) return tenure.device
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
  const createBuffer = kept(shared.createBuffer as never),
    createTexture = kept(shared.createTexture as never)
  const maker = new Proxy(shared, {
    get(target, key) {
      if (key === 'createBuffer') return createBuffer
      if (key === 'createTexture') return createTexture
      const value = Reflect.get(target, key, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  makers.set(maker, shared)
  return (tenure.device = maker)
}

/** Holds the tenure of the device behind `device`; the returned release, called once, lets it go,
 *  and the last one ends it: what was made in it is destroyed, the next ask makes anew. */
export function holdDeviceTenure(device: GPUDevice) {
  const shared = sharedOf(device),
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
 *  while it lasts, made on that device (`makerOf`); `known` answers what was made, asking nothing.
 *  A call that finds its value made allocates nothing. */
export function oncePerSharedDevice<T>(make: (device: GPUDevice) => T) {
  const made = new WeakMap<Tenure, T>()
  const once = (device: GPUDevice) => {
    const shared = sharedOf(device),
      tenure = tenureAt(shared)
    let value = made.get(tenure)
    if (value === undefined) made.set(tenure, (value = make(makerOf(shared, tenure))))
    return value
  }
  const known = (device: GPUDevice) => {
    const tenure = tenures.get(sharedOf(device))
    return tenure && made.get(tenure)
  }
  return Object.assign(once, { known })
}

/** `oncePerSharedDevice` for a value of each `key` — a format, a flag —, made once for each. */
export function oncePerSharedDeviceKey<K, T>(make: (device: GPUDevice, key: K) => T) {
  const keyed = oncePerSharedDevice((device) => ({ device, values: new Map<K, T>() }))
  return (device: GPUDevice, key: K) => {
    const { device: maker, values } = keyed(device)
    let value = values.get(key)
    if (value === undefined) values.set(key, (value = make(maker, key)))
    return value
  }
}
