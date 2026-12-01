import { dagSelectionShader } from './shader/shader.ts'
import type { CutSteps } from './cut/cutSteps.ts'
import { dagBindEntries } from './shader/bindings.ts'
import { validatedOrWhy, validationScope } from '../../gpu/core/errorScope.ts'
import { checkShaderModule } from '../../gpu/core/shaderModule.ts'
import type { CameraFrames, DagGroup } from './cameraFrames.ts'
import { createDagStages } from './stages.ts'
import { dagArmGroup, dagArmLayout } from './arm.ts'
import { cutOcclusionLayout } from './occlusion.ts'
import { dropAheadCut, keepAheadCut, takeAheadCut, type AheadCut } from './aheadCut.ts'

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
    // Everything the scope must judge is made before the first `await`; the opening cut takes
    // what was made ahead of it (`dagStagesAhead`), made again by none.
    const ahead = copies ? undefined : takeAheadCut(device, clipPlane, occlusion)
    const {
      layout,
      armLayout,
      module: made,
    } = ahead?.recipe ?? dagCutRecipe(device, clipPlane, copies)
    const bindGroup = frames.bindGroup(layout, buffers)
    const armGroup = dagArmGroup(device, armLayout, arm.work, arm.args, arm.base)
    steps?.begin('shader module')
    const module = await checkShaderModule(made, 'camera cut selection')
    steps?.begin('pipelines')
    const stages =
      (await aheadStages(ahead, steps)) ??
      (await createDagStages(device, layout, occlusion, module, armLayout, steps))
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

/** The stages of the cut asked `ahead`, the making `steps` told each pipeline handed back from
 *  now; none where none was asked, or where the device refused them: the making asks its own. */
function aheadStages(ahead: AheadCut | undefined, steps: CutSteps | undefined) {
  if (!ahead) return undefined
  ahead.steps = steps
  return ahead.stages
}

/** The opening cut's stages asked of `device` ahead of its making, as a preparation starts: the
 *  recipe and the occlusion's layout `createDagPipeline` asks for the project switch `clipPlane` —
 *  never the copies' variant, asked once a session draws copies (`cutCopies.ts`) —, and their
 *  stages, compiled before any other program, never queued behind the lighting's. The cut's making
 *  takes them all (`takeAheadCut`): no layout, module nor stage of it is made twice. Its layouts
 *  and module are judged by a scope of their own, popped at once: refused, they are kept for none,
 *  and the making makes its own anew. Nothing awaits the stages; a refusal of theirs is the
 *  making's to say, which asks its own then. */
export function dagStagesAhead(device: GPUDevice, clipPlane: boolean) {
  let cut: AheadCut | undefined
  const drop = () => cut && dropAheadCut(device, cut)
  // Nothing returned: the scope is judged as soon as it is popped, never after the compiles.
  void validationScope(device, () => {
    const recipe = dagCutRecipe(device, clipPlane, false)
    const occlusion = cutOcclusionLayout(device)
    const made: AheadCut = { clipPlane, recipe, occlusion, stages: Promise.resolve(undefined) }
    const told = { note: (note: string) => made.steps?.note(note) }
    const { layout, module, armLayout } = recipe
    made.stages = createDagStages(device, layout, occlusion, module, armLayout, told).catch(
      () => undefined,
    )
    keepAheadCut(device, (cut = made))
  }).then(({ error }) => error && drop(), drop)
}
