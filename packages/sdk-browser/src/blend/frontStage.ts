import { preparedPipeline, type PreparedPipeline } from '../lighting/deferred/fullscreen.ts'
import { FRONT_OUTPUTS, type FrontOutputs } from '../lighting/reflections/frontLayer.ts'
import { frontTileLayout } from '../lighting/reflections/frontTiles.ts'
import { fragmentTargets } from '../gpu/core/fragmentOutputs.ts'
import { stageDescriptors, type FrontStagePipelines } from './stagePipelines.ts'
import { blendFrontShader, blendReflects } from './frontStageWgsl.ts'
import { hasLightingLobes } from '../materials/surface/physicalLobes.ts'
import { cullOf } from './plan/planCull.ts'
import type { BlendedSurface } from './pipelines.ts'
import type { Clipping } from '../gpu/core/clipDistances.ts'
import type { SurfaceProgram } from '../materials/graph/surfaceProgram.ts'
import { NO_WPO, type WpoSet } from '../materials/graph/wpoProgram.ts'
import { emptyLayout } from './transmission/distortionGroups.ts'
import { waterTableLayout } from './water/waterExclusionTable.ts'
import { PLAIN_VARIANT, type BlendVariant } from './variant.ts'

/** What a front pass of the transparents `items` writes (`FrontOutputs`): nothing past the covering
 *  depth and flags unless one reflects, the lobes too where one carries a lobe. The one decision of
 *  prepare's compile (`prepareFrontStage`) and of the scene refresh the frame reads
 *  (`blendState.frontOutputs`). */
export function frontStageOf(items: readonly BlendedSurface[]): FrontOutputs {
  if (!items.some((item) => blendReflects(item.surface))) return 0
  return items.some((item) => hasLightingLobes(item.surface)) ? 2 : 1
}

/** A stage's compile started once, no frame waiting for it (`PreparedPipeline.prepare`): nothing once
 *  it is compiled — what a frame's entry asks ahead of the image that binds it. */
export const startStage = (stage: Pick<FrontStagePipelines, 'ready' | 'prepare'>) =>
  void (stage.ready || stage.prepare().catch(() => undefined))

/** A stage's three culls behind one envelope (`FrontStagePipelines`): `describe` is called once, at the first ask or prepare, and each
 *  descriptor is made a prepared pipeline; a rank picks its cull's. Nothing is described nor compiled before. */
export function stageOfCulls(
  device: GPUDevice,
  describe: () => GPURenderPipelineDescriptor[],
): FrontStagePipelines {
  let culls: PreparedPipeline<GPURenderPipeline>[] | undefined
  const made = () =>
    (culls ??= describe().map((descriptor) => preparedPipeline(device, descriptor)))
  return {
    get ready() {
      return !!culls && culls.every((cull) => cull.ready)
    },
    ask() {
      for (const cull of made()) cull.ask()
    },
    prepare: () => Promise.all(made().map((cull) => cull.prepare())),
    at: (rank) => made()[cullOf(rank)].get(),
  }
}

/**
 * The front stages of a device's blend layout, one set of three culls for each `FrontOutputs`, its
 * module of its own (`blendFrontShader`): what every blend program's front pass draws with, whatever its
 * lights' key. Their depth is tested near or equal and written unbiased (`stageDescriptors`) — the
 * nearest fragment that covers or reflects is the one kept —, on the blend group alone. Nothing is described nor compiled
 * before its first ask: prepare's, for what the scene's transparents reach (`prepare`), or a frame's that
 * reaches another (`ask`), off the frame, the frames held until it lands. A scene without a transparent
 * never asks one. A rank of any blending mode draws its cull's. `clipping`, how their modules cut
 * at a view's plane (`../gpu/core/clipDistances.ts`); `graphs`, the programs of the graphs its items
 * wear (`graphWgsl.ts`), `offsets` those of them that move their vertices.
 */
export function createFrontStages(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  clipping?: Clipping,
  graphs: readonly SurfaceProgram[] = [],
  offsets: WpoSet = NO_WPO,
  world: BlendVariant = PLAIN_VARIANT,
) {
  const sets: FrontStagePipelines[] = [],
    cutSets: FrontStagePipelines[] = []
  const setOf = (outputs: FrontOutputs, cut: boolean): FrontStagePipelines =>
    stageOfCulls(device, () => {
      const module = device.createShaderModule({
        label: 'Trillion3D front stage',
        code: blendFrontShader(outputs, clipping, graphs, offsets, cut),
      })
      const fragment = {
        module,
        entryPoint: 'fsFront',
        targets: fragmentTargets(FRONT_OUTPUTS[outputs]),
      }
      // The pass that lights the layer marks the tiles it writes (`FrontTiles`), through a group of its own.
      return stageDescriptors(device, module, layout, fragment, true, [
        ...(outputs === 3 ? [frontTileLayout(device)] : cut ? [emptyLayout(device)] : []),
        ...(cut ? [waterTableLayout(device)] : []),
      ])
    })
  // The set of the variant that cuts the water's surface exists where the programs are the variant for a world with exclusion volumes.
  return (outputs: FrontOutputs, cut = false) =>
    cut && world.exclusion
      ? (cutSets[outputs] ??= setOf(outputs, true))
      : (sets[outputs] ??= setOf(outputs, false))
}

/** Prepare's compile of the front stage the scene's transparents `items` reach (`frontStageOf`) where the settings trace the
 *  front layer (`traced`, `reflectionFrontLayer`), else of the covering depth's alone, the one the pass draws; with them; none
 *  without a transparent. Refused, no front pass draws (`frontPass.ts`). */
export const prepareFrontStage = (
  stages: ReturnType<typeof createFrontStages>,
  items: readonly BlendedSurface[],
  traced: boolean,
) =>
  items.length
    ? stages(traced ? frontStageOf(items) : 0)
        .prepare()
        .catch(() => undefined)
    : undefined
