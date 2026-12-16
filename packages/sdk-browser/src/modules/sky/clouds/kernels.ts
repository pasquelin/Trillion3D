// The clouds' generators' kernels: the entry points of one text compiled together over one layout.
import { buildComputeStages } from '../../../gpu/core/computeStages.ts'

/** The kernels `entryPoints` of `code`, compiled together over the one layout of `entries`, which
 *  every kernel of the module shares (one it does not use is left unbound by its shader). */
export async function compileKernels<E extends string>(
  device: GPUDevice,
  label: string,
  code: string,
  entries: readonly GPUBindGroupLayoutEntry[],
  entryPoints: readonly E[],
) {
  const layout = device.createBindGroupLayout({ label, entries: [...entries] })
  const module = device.createShaderModule({ label, code })
  const pipelines = await buildComputeStages(device, [layout], module, entryPoints)
  return { layout, pipelines }
}
