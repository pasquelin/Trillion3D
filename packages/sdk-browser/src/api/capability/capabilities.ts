import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { WEBGPU_REQUIRED_WGSL_FEATURES } from '../../session/engine/common.ts'
import { gpuCapsOfFeatures } from '../../gpu/core/gpuCaps.ts'

/** What this machine's WebGPU grants, read before any session opens. */
export type GpuCapabilities = {
  /** `'full'` with GPU timestamps, `'degraded'` without them, `'unavailable'` with no adapter. */
  tier: 'full' | 'degraded' | 'unavailable'
  /** The features offered: the drawing device's once one is granted or handed in. */
  extensions: string[]
  /** One sentence saying what was granted, or why nothing was. */
  reason: string
  /** The adapter a device is asked of; `null` when none was granted or a device was handed in. */
  adapter: GPUAdapter | null
}

/** The refusal of a machine that grants no WebGPU: the engine draws with nothing else. */
export const webgpuUnavailable = (reason: string) =>
  new EngineError(
    'WEBGPU_UNAVAILABLE',
    `Trillion3D draws with WebGPU only, and this browser grants none: ${reason}. ` +
      'Open the page in a browser with WebGPU enabled.',
  )

/** The refusal of a world whose device the GPU lost `losses` times in a row, each soon after its
 *  grant, the last for `message`: it asks for no other (`final` in its details, beside the losses
 *  every reopen recovers from, `markWebgpuLost`). */
export const webgpuLost = (losses: number, message: string) =>
  new EngineError(
    'WEBGPU_LOST',
    `The GPU lost Trillion3D's device ${losses} times in a row (${message}): it has no room for ` +
      'this page now. Close other pages that draw with the GPU, then reload.',
    { final: true, losses, message },
  )

/** The refusal of a world drawing on the page's own device (`WorldOptions.device`) once it is lost
 *  for `message`: the engine asks for no other in the page's place (`final` in its details). */
export const pageDeviceLost = (message: string) =>
  new EngineError(
    'WEBGPU_LOST',
    `The page's WebGPU device was lost (${message}): ask for another and create the worlds that ` +
      'drew on it again.',
    { final: true, losses: 1, message },
  )

/** The capabilities of a machine that grants nothing, and why. */
const unavailable = (reason: string): GpuCapabilities => ({
  tier: 'unavailable',
  extensions: [],
  reason,
  adapter: null,
})

/** Why `gpu`'s shader language cannot compile the engine's programs: the required WGSL language
 *  features it lacks (`WEBGPU_REQUIRED_WGSL_FEATURES`), or `undefined` when it has them all. */
export function wgslRefusal(gpu: GPU): string | undefined {
  const offered = gpu.wgslLanguageFeatures
  const missing = WEBGPU_REQUIRED_WGSL_FEATURES.filter((name) => !offered?.has(name))
  return missing.length ? `its WGSL lacks ${missing.join(', ')}` : undefined
}

/** The WebGPU entry point of `environment`: the one handed in, else `navigator.gpu` where a
 *  navigator exists. */
export const gpuOf = (environment: { gpu?: GPU }) =>
  environment.gpu ?? (typeof navigator === 'undefined' ? undefined : navigator.gpu)

/** The tier a set of granted features reaches. */
const tierOf = (features: { has(name: string): boolean }) =>
  gpuCapsOfFeatures(features).timestamp ? ('full' as const) : ('degraded' as const)

/** Checks what this machine's WebGPU grants, and says why when it grants nothing. `gpu` stands
 *  for `navigator.gpu`. */
export async function detectCapabilities(
  environment: { gpu?: GPU } = {},
): Promise<GpuCapabilities> {
  const gpu = gpuOf(environment)
  if (!gpu) return unavailable('the browser exposes no navigator.gpu')
  const refusal = wgslRefusal(gpu)
  if (refusal) return unavailable(refusal)
  const adapter = await gpu.requestAdapter()
  if (!adapter) return unavailable('no WebGPU adapter')
  return {
    tier: tierOf(adapter.features),
    extensions: [...adapter.features],
    reason: 'WebGPU adapter available',
    adapter,
  }
}

/** THE PUBLISHED CAPABILITIES: those of the device the session draws with — granted from
 *  `adapter`, or handed in by the host (no adapter) —, never the adapter's, which may offer what
 *  the device was not granted. */
export const deviceCapabilities = (
  device: GPUDevice,
  adapter: GPUAdapter | null = null,
): GpuCapabilities => ({
  tier: tierOf(device.features),
  extensions: [...device.features],
  reason: adapter ? 'WebGPU device granted' : 'WebGPU device handed in by the host',
  adapter,
})
