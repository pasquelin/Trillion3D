// The deformation stage's pipelines: built together, once a device, and asked of it as soon as a
// session's need of them is known — its prepare's start for the roots it opens with, a model's
// manifest read for one joining it (`deformationStagesAhead`) —, so that the compute, made later
// (`compute.ts`), finds them built or building with the layouts and modules they were made of.
import { buildComputeStage } from '../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { DEFORMATION_COMPUTE_WGSL, deformationBindings } from './computeWgsl.ts'
import { ANIMATION_BANK_WGSL, animationBankBindings } from './bankWgsl.ts'
import { ANIMATION_BANK_PASS, DEFORMATION_PASS } from './labels/pass.ts'

/** The layouts the stage binds: its own group's, and the bank pass's. */
const deformationLayouts = (device: GPUDevice) => ({
  layout: device.createBindGroupLayout({ entries: deformationBindings() }),
  bankLayout: device.createBindGroupLayout({ entries: animationBankBindings() }),
})

/** The stage's two pipelines and the bank pass's, built together on `layouts`. */
function buildDeformationStages(
  device: GPUDevice,
  { layout, bankLayout }: ReturnType<typeof deformationLayouts>,
) {
  const module = device.createShaderModule({ code: DEFORMATION_COMPUTE_WGSL })
  return Promise.all([
    buildComputeStage(device, [layout], module, 'deform', undefined, DEFORMATION_PASS),
    buildComputeStage(device, [layout], module, 'deformListed', undefined, DEFORMATION_PASS),
    buildComputeStage(
      device,
      [bankLayout],
      device.createShaderModule({ code: ANIMATION_BANK_WGSL }),
      'poseTracks',
      undefined,
      ANIMATION_BANK_PASS,
    ),
  ])
}

/** The stage's layouts and its three pipelines on `device`, made at its first ask and kept for
 *  every later one: the ask ahead and the compute's share one set of layouts and modules. A refused
 *  build is dropped, and made again at the next ask (`oncePerDevice`). */
export const deformationStages = oncePerDevice(async (device: GPUDevice) => {
  const layouts = deformationLayouts(device)
  const [pipeline, listedPipeline, bankPipeline] = await buildDeformationStages(device, layouts)
  return { ...layouts, pipeline, listedPipeline, bankPipeline }
})

/** The stage's layouts and pipelines `device` holds let go, its module off for the session that
 *  owns the device (a session's handle): its next ask makes them again, a pipeline the device keeps
 *  for the engine (`pipelineCache.ts`) found made. */
export const forgetDeformationStages = (device: GPUDevice) => deformationStages.forget(device)

/** The stage's pipelines asked of `device` ahead of its compute, which binds them once made
 *  (`createDeformationCompute`): nothing awaits them here, and a refusal is the compute's to say
 *  when it asks them again. */
export function deformationStagesAhead(device: GPUDevice) {
  deformationStages(device).catch(() => undefined)
}
