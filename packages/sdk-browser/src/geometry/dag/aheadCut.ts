import type { CutSteps } from './cut/cutSteps.ts'
import type { createDagStages } from './stages.ts'

/** The opening cut's making asked ahead on a session's device (`dagStagesAhead`, `pipeline.ts`):
 *  the project switch it was asked for, what its stages are made of — its layout, its arming
 *  kernel's and its module —, its occlusion's layout, its stages compiling (`undefined` once
 *  refused), and the making that took it, told each pipeline handed back from then (`steps`). */
export type AheadCut = {
  readonly clipPlane: boolean
  readonly recipe: {
    readonly layout: GPUBindGroupLayout
    readonly armLayout: GPUBindGroupLayout
    readonly module: GPUShaderModule
  }
  readonly occlusion: GPUBindGroupLayout
  stages: Promise<Awaited<ReturnType<typeof createDagStages>> | undefined>
  steps?: Pick<CutSteps, 'note'>
}

/** Each device's opening cut asked ahead, until the making of its first cut takes it: held weakly
 *  by the session's handle, it goes with it. */
const aheadCuts = new WeakMap<GPUDevice, AheadCut>()

/** `cut`, asked ahead on `device`, kept for the making of its first cut (`takeAheadCut`). */
export const keepAheadCut = (device: GPUDevice, cut: AheadCut) => void aheadCuts.set(device, cut)

/** The occlusion's layout of the cut asked ahead on `device`, which the making's occlusion takes
 *  (`createCutOcclusion`): it binds the very layout the stages were built on. */
export const aheadCutOcclusion = (device: GPUDevice) => aheadCuts.get(device)?.occlusion

/** The cut asked ahead on `device`, taken once by the making of a cut of the same switch
 *  `clipPlane` over its `occlusion` layout, which makes none of its layouts, module nor stages
 *  again: a later cut makes its own. */
export function takeAheadCut(device: GPUDevice, clipPlane: boolean, occlusion: GPUBindGroupLayout) {
  const cut = aheadCuts.get(device)
  if (cut?.clipPlane !== clipPlane || cut.occlusion !== occlusion) return undefined
  aheadCuts.delete(device)
  return cut
}
