// The WebGPU device every proof runs on, written once: the device the engine opens for a world
// (`requestExplorerDevice`) — every optional feature it can use, the adapter's limits up to what it
// binds — so the engine is proved on the device a page gives it, on the adapter the proof's profile
// holds (`proofProfile.ts`): this GPU's own by default, WebGPU's default limits where
// `TRILLION3D_PROOF_PROFILE=mobile` asks them.

import { requestExplorerDevice } from '../../../packages/sdk-browser/src/session/gpuDevice.ts'
import { shaderErrors } from '../../../packages/sdk-browser/src/gpu/core/shaderModule.ts'
import { validationScope } from '../../../packages/sdk-browser/src/gpu/core/errorScope.ts'

/**
 * Opens the engine's device, hooks collection of uncaptured errors, and returns what is needed to
 * compile and close cleanly; `null` when there is no WebGPU adapter. `features` and
 * `requiredLimits` name what the proof needs of it: those the adapter offers must be granted, or
 * the opening throws, naming them. `off` names optional features the device is opened without —
 * the session's own switch (`trillion3dGpuFeaturesOff`) —, to prove the path the engine takes on an
 * adapter that lacks them.
 *
 * - `compile(code)` returns `{ module, compilation }`; `compilation` keeps only messages of type
 *   `error`, WGSL compiler warnings not being correctness discrepancies.
 * - `buffer(size, usage)` makes an unlabelled buffer of the proof's: `fermer` destroys it with the
 *   device.
 * - `fermer()` waits for the queue (`onSubmittedWorkDone`) before reading `adapter.info` and
 *   destroying the device, then returns the GPU reading in its two forms: `court` (vendor and
 *   architecture) and `complet` (the four filled fields).
 */
export async function openGpuDevice(
  features: GPUFeatureName[] = [],
  requiredLimits: Record<string, number> = {},
  off: GPUFeatureName[] = [],
) {
  const adapter = await navigator.gpu?.requestAdapter()
  if (!adapter) return null
  const device = await requestExplorerDevice(adapter, off)
  const held = device.limits as unknown as Record<string, number>
  // A `min…` limit is an alignment: the device holds it when its own is no larger.
  const lacking = [
    ...features.filter((name) => adapter.features.has(name) && !device.features.has(name)),
    ...Object.entries(requiredLimits)
      .filter(
        ([name, value]) => !(name.startsWith('min') ? held[name] <= value : held[name] >= value),
      )
      .map(([name, value]) => `${name} ${value}`),
  ]
  if (lacking.length) {
    device.destroy()
    throw new Error(`the engine's device lacks what the proof needs: ${lacking.join(', ')}`)
  }
  const errors: string[] = []
  device.addEventListener('uncapturederror', (event) => errors.push(event.error.message))
  return {
    adapter,
    device,
    errors,
    buffer: (size: number, usage: GPUBufferUsageFlags) => device.createBuffer({ size, usage }),
    async compile(code: string) {
      const module = device.createShaderModule({ code })
      const compilation = (await module.getCompilationInfo()).messages
        .filter((message) => message.type === 'error')
        .map((message) => message.message)
      return { module, compilation }
    },
    async fermer() {
      await device.queue.onSubmittedWorkDone()
      const info = adapter.info ?? {}
      const fields = (['vendor', 'architecture', 'device', 'description'] as const).map(
        (c) => info[c],
      )
      device.destroy()
      return {
        court: `${fields[0]} ${fields[1]}`,
        complet: fields.filter(Boolean).join(' / '),
      }
    },
  }
}

/**
 * Opens the device and compiles `code`, the prologue of every one-shader probe: the device and its
 * module, or the result the probe returns as is (no adapter, or the compiler's errors).
 */
export async function openGpuModule(
  code: string,
): Promise<
  | { unavailable: string; module?: undefined }
  | { compilation: string[]; errors: string[]; module?: undefined }
  | { gpu: NonNullable<Awaited<ReturnType<typeof openGpuDevice>>>; module: GPUShaderModule }
> {
  const gpu = await openGpuDevice()
  if (!gpu) return { unavailable: 'no WebGPU adapter' }
  const { module, compilation } = await gpu.compile(code)
  if (compilation.length) return { compilation, errors: gpu.errors }
  return { gpu, module }
}

/** One text to compile, under its name. */
export type NamedText = { name: string; code: string }

/** What the device refused of `make`, under a validation scope of its own: `label`, then the
 *  error's message; none where it was made. A build off the thread is refused by its promise, not
 *  in the scope: both are read. */
export async function refusal(device: GPUDevice, label: string, make: () => unknown) {
  const { error } = await validationScope(device, make).catch((refused: Error) => ({
    error: refused,
  }))
  return error ? `${label}: ${error.message}` : undefined
}

/**
 * Each of `texts` compiled on the engine's device under its own error scope, so a refused text
 * leaves nothing to the device's uncaptured errors: its errors are the compiler's (`module: …`),
 * then what `checks` refuses of its module. `checks` is made once on the device, with what its
 * checks build beside, given back by its `dispose` once every text is read. Answers the GPU
 * reading (`fermer`), each text's verdict, and the device's uncaptured errors.
 */
export async function compiledTexts<T extends NamedText>(
  texts: readonly T[],
  checks: (device: GPUDevice) => {
    check: (module: GPUShaderModule, text: T) => Promise<(string | undefined)[]>
    dispose?: () => void
  },
) {
  const gpu = await openGpuDevice()
  if (!gpu) throw new Error('WebGPU must be available')
  const { device } = gpu
  const { check, dispose } = checks(device)
  const verdicts: { name: string; errors: string[] }[] = []
  for (const text of texts) {
    const { name, code } = text
    const { value: module } = await validationScope(device, () =>
      device.createShaderModule({ label: name, code }),
    )
    const compiled = (await shaderErrors(module)).map((message) => `module: ${message.message}`)
    const refused = (await check(module, text)).filter((error) => error !== undefined)
    verdicts.push({ name, errors: [...compiled, ...refused] })
  }
  dispose?.()
  const { complet: adapter } = await gpu.fermer()
  return { adapter, verdicts, uncaptured: gpu.errors }
}
