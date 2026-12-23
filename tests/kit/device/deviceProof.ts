// What the device proofs share: open the WebGPU device, run the proof's sequences, close it,
// and report the adapter, the events and the errors beside what the sequences returned.
import { openGpuDevice } from './webgpuDevice.ts'

/** Result common to every device proof: the adapter reading or `unavailable` (unavailable) /
 *  `error` (error) on failure, the events and errors collected, plus whatever `body` filled in. */
interface DeviceResult {
  unavailable?: string
  error?: string
  adapter?: string
  events?: unknown[]
  errors?: string[]
  passes?: Record<string, unknown>
  sans?: unknown
  with?: unknown
  witness?: unknown
}

/**
 * Common envelope of a device proof: opens the device (`openGpuDevice`), runs
 * `body(device, events, result)` — which fills `result` as it goes, so what ran before a failure is
 * still reported —, closes the device. This function only carries what every device proof repeats
 * identically; `R` names the fields a proof adds to the common result.
 */
export async function runOnDevice<R extends object = object>(
  body: (device: GPUDevice, events: unknown[], result: Partial<R> & DeviceResult) => Promise<void>,
  requiredLimits?: Record<string, number>,
): Promise<Partial<R> & DeviceResult> {
  const gpu = await openGpuDevice([], requiredLimits)
  if (!gpu) return { unavailable: 'no WebGPU adapter' } as Partial<R> & DeviceResult
  const { device, errors } = gpu
  const events: unknown[] = [],
    result = {} as Partial<R> & DeviceResult
  try {
    await body(device, events, result)
  } catch (error) {
    const trace = error instanceof Error ? (error.stack ?? '') : ''
    await gpu.fermer()
    return { error: String(error) + trace, ...result, events, errors }
  }
  const info = await gpu.fermer()
  return { adapter: info.court, ...result, events, errors }
}

/** A proof over the paged scene: `sequence(device, events)`, reported under `passes.paged`. */
export function runPasses(
  sequence: (device: GPUDevice, events: unknown[]) => Promise<unknown>,
): Promise<DeviceResult> {
  return runOnDevice(async (device, events, result) => {
    result.passes = { paged: await sequence(device, events) }
  })
}

/** A proof of one reading: `sequence(device, events)`, reported under `reading`. */
export function runReading<T>(sequence: (device: GPUDevice, events: unknown[]) => Promise<T>) {
  return runOnDevice<{ reading: T }>(async (device, events, result) => {
    result.reading = await sequence(device, events)
  })
}

/** A proof without temporal accumulation (`sans`), with it (`with`), then with it again — the A/A
 *  witness (`witness`): `sequence(device, events, temporal)` for each. */
export function runAccumulation(
  sequence: (device: GPUDevice, events: unknown[], temporal: boolean) => Promise<unknown>,
): Promise<DeviceResult> {
  return runOnDevice(async (device, events, result) => {
    result.sans = await sequence(device, events, false)
    result.with = await sequence(device, events, true)
    result.witness = await sequence(device, events, true)
  })
}

/** Records the label of every render and compute pass `device` encodes from now on, and how many of each
 *  (`counts`, by `render <label>` and `compute <label>`), until `restore` gives the device its own
 *  `createCommandEncoder` back. */
export function recordPassLabels(device: GPUDevice) {
  const labels = new Set<string>(),
    counts = new Map<string, number>()
  const note = (kind: string, label = '') => {
    labels.add(label)
    const name = `${kind} ${label}`
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  const create = device.createCommandEncoder.bind(device)
  device.createCommandEncoder = (descriptor) => {
    const encoder = create(descriptor),
      render = encoder.beginRenderPass.bind(encoder),
      compute = encoder.beginComputePass.bind(encoder)
    encoder.beginRenderPass = (pass) => (note('render', pass.label), render(pass))
    encoder.beginComputePass = (pass) => (note('compute', pass?.label), compute(pass))
    return encoder
  }
  return { labels, counts, restore: () => void (device.createCommandEncoder = create) }
}
