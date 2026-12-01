import { dagSelectionShader } from './shader/shader.ts'
import type { CutSteps } from './cut/cutSteps.ts'
import { dagBindEntries } from './shader/bindings.ts'
import { validated, validatedOrWhy } from '../../gpu/core/errorScope.ts'
import { checkShaderModule } from '../../gpu/core/shaderModule.ts'
import type { CameraFrames, DagGroup } from './cameraFrames.ts'
import { createDagStages } from './stages.ts'
import { dagArmGroup, dagArmLayout } from './arm.ts'
import { cutOcclusionLayout } from './occlusion.ts'

/** What the cut's stages are made of on `device`: its layout, its arming kernel's and its module,
 *  of one text but for the project switch `clipPlane` and the copies' variant `copies` — the one
 *  recipe of the cut's making (`createDagPipeline`) and of its stages asked ahead
 *  (`dagStagesAhead`), so the stages asked ahead are always those the making finds. */
function dagCutRecipe(device: GPUDevice, clipPlane: boolean, copies: boolean) {
  return {
    layout: device.createBindGroupLayout({ entries: dagBindEntries(copies) }),
    armLayout: dagArmLayout(device),
    module: device.createShaderModule({ code: dagSelectionShader(clipPlane, copies) }),
  }
}

/** The selection stages and the arming kernel, the cut's bind group over `frames` and the arming
 *  group over `arm.work` from its first frame counter, word `arm.base` (`dagWorkLayout`), and
 *  `arm.args`, under one validation scope, or why the device refused them; the stages that read
 *  the pyramid on `occlusion` too (`occlusion.ts`). One layout and one text whatever the world but
 *  for the project switch `clipPlane` (`dagSelectionShader`) and `copies`, the variant of a session
 *  that draws copies of models' instances, which binds their placements' records
 *  (`buffers.copies`, `cutCopies.ts`): every table is a record table (`cut/cutTables.ts`). A text
 *  that does not compile throws its compiler's messages. */
export function createDagPipeline(
  device: GPUDevice,
  buffers: DagGroup,
  frames: CameraFrames,
  arm: { work: GPUBuffer; args: GPUBuffer; base: number },
  occlusion: GPUBindGroupLayout,
  steps?: CutSteps,
  clipPlane = false,
  copies = false,
) {
  return validatedOrWhy(device, async () => {
    // Everything the scope must judge is made before the first `await`.
    const { layout, armLayout, module: made } = dagCutRecipe(device, clipPlane, copies)
    const bindGroup = frames.bindGroup(layout, buffers)
    const armGroup = dagArmGroup(device, armLayout, arm.work, arm.args, arm.base)
    steps?.begin('shader module')
    const module = await checkShaderModule(made, 'camera cut selection')
    steps?.begin('pipelines')
    const stages = await createDagStages(device, layout, occlusion, module, armLayout, steps)
    return {
      /** Bind layout, returned with the stages: the dispatch bench mounts the previous cut on
       *  EXACTLY this one, instead of retyping a fourth copy. */
      layout,
      module,
      ...stages,
      bindGroup,
      armGroup,
    }
  })
}

/** The opening cut's stages asked of `device` ahead of its making, as a preparation starts: the
 *  text, the layouts and the stages `createDagPipeline` asks for the project switch `clipPlane` —
 *  never the copies' variant, asked once a session draws copies (`cutCopies.ts`) —, their compiles
 *  asked before any other program's, never queued behind the lighting's. The cut's making finds them
 *  compiled or compiling on the device (`../../gpu/core/pipelineCache.ts`): nothing awaits them, a
 *  refusal is the making's to say. */
export function dagStagesAhead(device: GPUDevice, clipPlane: boolean) {
  validated(device, () => {
    const { layout, armLayout, module } = dagCutRecipe(device, clipPlane, false)
    return createDagStages(device, layout, cutOcclusionLayout(device), module, armLayout)
  }).catch(() => undefined)
}
