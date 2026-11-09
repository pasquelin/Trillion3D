// The deformation stage's pipelines: built together by its compute (`compute.ts`), and asked of the
// device as soon as a session's need of them is known — its prepare's start for the roots it opens
// with, a model's manifest read for one joining it (`deformationStagesAhead`) —, so that the
// compute, made later, finds them built or building on its device (`../gpu/core/pipelineCache.ts`).
import { buildComputeStage } from '../gpu/core/computeStages.ts'
import { DEFORMATION_COMPUTE_WGSL, deformationBindings } from './computeWgsl.ts'
import { ANIMATION_BANK_WGSL, animationBankBindings } from './bankWgsl.ts'
import { ANIMATION_BANK_PASS, DEFORMATION_PASS } from './pass.ts'

/** The layouts the stage binds: its own group's, and the bank pass's. */
export const deformationLayouts = (device: GPUDevice) => ({
  layout: device.createBindGroupLayout({ entries: deformationBindings() }),
  bankLayout: device.createBindGroupLayout({ entries: animationBankBindings() }),
})

/** The stage's two pipelines and the bank pass's, built together on `layouts`. */
export function buildDeformationStages(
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

/** The stage's pipelines asked of `device` ahead of its compute, which binds them once made
 *  (`createDeformationCompute`): nothing awaits them here, and a refusal is the compute's to say
 *  when it asks them again. */
export function deformationStagesAhead(device: GPUDevice) {
  buildDeformationStages(device, deformationLayouts(device)).catch(() => undefined)
}
