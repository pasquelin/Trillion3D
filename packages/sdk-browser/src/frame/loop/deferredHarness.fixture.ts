import { pipelineLabel } from '../../lighting/deferred/compileLedger.ts'
import type { createDeferredLighting } from '../../lighting/deferred/deferred.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

/**
 * A device whose `createRenderPipelineAsync` distinguishes the variant by the module name (set by
 * `createCheckedShaderModule` via `${label}_LIGHTING` / `${label}_COMPOSE`): UNLIT resolves at
 * once, DIRECT and BOUNCE stay pending until `finishCompilation()` (or `failCompilation()`) has
 * been called, exactly like a real compilation that lasts several frames.
 */
export function deferredLightingHarness() {
  let resolveGate: () => void, rejectGate: (error: Error) => void
  const gate = new Promise<void>((resolve, reject) => {
    resolveGate = resolve
    rejectGate = reject
  })
  const { device } = fakeDevice()
  const compile = device.createRenderPipelineAsync
  device.createRenderPipelineAsync = async (descriptor) => {
    const label = pipelineLabel(descriptor)
    if (label.startsWith('DIRECT') || label.startsWith('BOUNCE')) await gate
    return compile.call(device, descriptor)
  }
  return {
    device,
    finishCompilation: () => resolveGate(),
    failCompilation: () => rejectGate(new Error('CONTRACT_COMPILE_FAILED')),
  }
}
export const view = () => ({}) as GPUTextureView
export const surface = {
  views: () => [view(), view(), view(), view()],
  stores: () => [view(), view()],
} as unknown as Parameters<Awaited<ReturnType<typeof createDeferredLighting>>['bind']>[0]
