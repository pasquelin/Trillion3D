// The particle draw's pipelines of a look (`webgpuParticleDraw.ts`): the plain one of each blend,
// compiled in the background, the routed ones and the alpha holdout's, prepared when asked.
import {
  PARTICLE_BLENDS,
  type ParticleBlend,
} from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { checkShaderModule } from '../../../gpu/core/shaderModule.ts'
import {
  buildRenderPipeline,
  preparedPipeline,
  type PreparedPipeline,
} from '../../../lighting/deferred/fullscreen.ts'
import { HOLDOUT_TARGET } from '../../../blend/holdout.ts'
import { preparedPipelines } from '../../../gpu/core/preparedPipelines.ts'
import { displayMaskLayout } from '../../../blend/display/displayFilter.ts'
import { DISC_TOPOLOGY, particleDrawShader } from './particlesWgsl.ts'
import type { DrawModules } from './moduleSet.ts'
import type { Clipping } from '../../../gpu/core/clipDistances.ts'
import { particleTargets } from '../particleTargets.ts'
import { PARTICLE_DRAW_PASS } from '../../../diagnostic/time/stage/passLabels.ts'

/** How a look's triangles are laid: a disc's strip, both faces; a mesh's list, the faces turned away
 *  from the view culled (its triangles counterclockwise seen from outside). */
const primitiveOf = (look: DrawModules): GPUPrimitiveState =>
  look.mesh === 'none'
    ? { topology: DISC_TOPOLOGY }
    : { topology: 'triangle-list', cullMode: 'back' }

/** The routed pipeline of each blend of `module`'s look on `layout`, its layout made by the first
 *  one asked. */
function routedPipelines(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  module: GPUShaderModule,
  primitive: GPUPrimitiveState,
) {
  let routedLayout: GPUPipelineLayout | undefined
  return preparedPipelines((blend: ParticleBlend) =>
    preparedPipeline(device, {
      label: `${PARTICLE_DRAW_PASS} ${blend} routed`,
      layout: (routedLayout ??= device.createPipelineLayout({
        bindGroupLayouts: [layout, displayMaskLayout(device)],
      })),
      vertex: { module, entryPoint: 'vs' },
      primitive,
      fragment: {
        module,
        entryPoint: 'fsRouted',
        constants: { DISPLAY_ROUTE: 1 },
        targets: particleTargets(blend, true),
      },
    }),
  )
}

/** The draw's pipelines of the look `look` on `layout`: the plain one of each blend, compiled in
 *  the background once its module's check passes, and the routed ones, prepared when asked. `fail`
 *  hears a pipeline not made, `failed` holding from then on. `clipping`, the way the module cuts at
 *  a view's plane (the project switch, `../../../gpu/core/clipDistances.ts`): none, the text holds none
 *  of it. */
export function buildPipelines(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  look: DrawModules,
  fail: (error: unknown) => void,
  clipping?: Clipping,
) {
  const plain: Partial<Record<ParticleBlend, GPURenderPipeline>> = {}
  // One module, its two fragment entries (`particleDrawShader`): made at once, so a routed
  // pipeline asked before its check settles builds on it.
  const module = device.createShaderModule({
      label: 'PARTICLE_DRAW',
      code: particleDrawShader(look, clipping),
    }),
    plainLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const routed = routedPipelines(device, layout, module, primitiveOf(look))
  // The alpha holdout's accumulation, made at the first image that draws it.
  let holdoutPipeline: PreparedPipeline<GPURenderPipeline> | undefined
  const holdout = () =>
    (holdoutPipeline ??= preparedPipeline(device, {
      label: `${PARTICLE_DRAW_PASS} alpha holdout`,
      layout: plainLayout,
      vertex: { module, entryPoint: 'vs' },
      primitive: primitiveOf(look),
      fragment: { module, entryPoint: 'fsHoldout', targets: [HOLDOUT_TARGET] },
    }))
  const made = { plain, routed, holdout, failed: false }
  checkShaderModule(module, 'PARTICLE_DRAW')
    .then(() =>
      Promise.all(
        PARTICLE_BLENDS.map(async (blend) => {
          plain[blend] = await buildRenderPipeline(device, {
            label: `${PARTICLE_DRAW_PASS} ${blend}`,
            layout: plainLayout,
            vertex: { module, entryPoint: 'vs' },
            primitive: primitiveOf(look),
            fragment: { module, entryPoint: 'fs', targets: particleTargets(blend) },
          })
        }),
      ),
    )
    .catch((error) => ((made.failed = true), fail(error)))
  return made
}

/** A look's pipelines (`buildPipelines`). */
export type DrawPipelines = ReturnType<typeof buildPipelines>
