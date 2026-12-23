import {
  FRONT_OUTPUTS,
  FRONT_SPLIT_OUTPUTS,
  type FrontOutputs,
} from '../lighting/reflections/frontLayer.ts'
import { frontTileLayout } from '../lighting/reflections/frontTiles.ts'
import { fragmentTargets, type FragmentOutput } from '../gpu/core/fragmentOutputs.ts'
import { holdsColorTargets } from '../gpu/core/colorBytes.ts'
import { DEPTH_FORMAT } from '../scene/targetFormats.ts'
import { stageDescriptors, type FrontStagePipelines } from './stagePipelines.ts'
import { radianceMarkBlendLayout, stageOfCulls } from './radianceMarkStage.ts'
import { blendFrontShader, blendFrontSplitShader, blendReflects } from './frontStageWgsl.ts'
import { hasLightingLobes } from '../materials/surface/physicalLobes.ts'
import type { BlendedSurface } from './pipelines.ts'
import type { Clipping } from '../gpu/core/clipDistances.ts'
import type { SurfaceProgram } from '../materials/graph/surfaceProgram.ts'
import { NO_WPO, type WpoSet } from '../materials/graph/wpoProgram.ts'
import { emptyLayout } from './transmission/distortionGroups.ts'
import { frontRipplesLayout, waterTableLayout } from '../modules/water/engine.ts'
import { PLAIN_VARIANT, type BlendVariant } from './variant.ts'

/** What a front pass of the transparents `items` writes (`FrontOutputs`): nothing past the covering
 *  depth and flags unless one reflects, the lobes too where one carries a lobe. The one decision of
 *  prepare's compile (`prepareFrontStage`) and of the scene refresh the frame reads
 *  (`blendState.frontOutputs`). */
export function frontStageOf(items: readonly BlendedSurface[]): FrontOutputs {
  if (!items.some((item) => blendReflects(item.surface))) return 0
  return items.some((item) => hasLightingLobes(item.surface)) ? 2 : 1
}

/**
 * The front stages of a device, one set of three culls for each `FrontOutputs`, its module of its own
 * (`blendFrontShader`): what every blend program's front pass draws with, whatever its lights' key.
 * Their depth is tested near or equal and written unbiased (`stageDescriptors`) — the nearest
 * fragment that covers or reflects is the one kept —, on the items' group (`radianceMarkBlendLayout`:
 * of the blend group what a stage that lights nothing reads), then the lit front layer's tile mask
 * or the water's cut groups: the blend group's four storage textures and the mask would be five, past
 * the four a device at WebGPU's defaults grants a stage. Nothing is described nor compiled
 * before its first ask: prepare's, for what the scene's transparents reach (`prepare`), or a frame's that
 * reaches another, swapped in off the frame (`compiledOrSwapped`, `encodeFrontPass`): asked before the
 * session's first image, the frames held for it, started after it with no frame held, no front pass
 * drawn until it lands. A scene without a transparent never asks one. A rank of any blending mode draws its cull's. `clipping`, how their modules cut
 * at a view's plane (`../gpu/core/clipDistances.ts`); `graphs`, the programs of the graphs its items
 * wear (`graphWgsl.ts`), `offsets` those of them that move their vertices.
 *
 * The lit layer's five targets take 40 colour bytes a sample (`FRONT_OUTPUTS[3]`): a device that holds
 * fewer (WebGPU's default is 32, `holdsColorTargets`) draws it in two passes of one module
 * (`blendFrontSplitShader`, `splitStage`), chosen once here from the device's limit, never by a frame.
 * A device that holds them keeps the one pass and its programs as they are. A layer the suns' shadow is projected onto, whose pass
 * writes its surface without lighting it (`outputs` one or two), draws the shaded variant (`shaded`): its lit fragments that do not
 * reflect write their normal too (`blendFrontShader`).
 */
export function createFrontStages(
  device: GPUDevice,
  clipping?: Clipping,
  graphs: readonly SurfaceProgram[] = [],
  offsets: WpoSet = NO_WPO,
  world: BlendVariant = PLAIN_VARIANT,
) {
  const sets: FrontStagePipelines[] = [],
    cutSets: FrontStagePipelines[] = []
  const ripples = world.ripples === true
  const split = !holdsColorTargets(
    device.limits,
    FRONT_OUTPUTS[3].map(({ format }) => format),
  )
  const setOf = (outputs: FrontOutputs, cut: boolean, shaded: boolean): FrontStagePipelines => {
    if (outputs !== 3 || !split) {
      const module = moduleOf(() =>
        device.createShaderModule({
          label: 'Trillion3D front stage',
          code: blendFrontShader(outputs, clipping, graphs, offsets, cut, shaded, ripples),
        }),
      )
      return frontCulls(
        device,
        module,
        'fsFront',
        FRONT_OUTPUTS[outputs],
        outputs,
        cut,
        ripples,
        true,
      )
    }
    const module = moduleOf(() =>
      device.createShaderModule({
        label: 'Trillion3D front stage',
        code: blendFrontSplitShader(clipping, graphs, offsets, cut, shaded, ripples),
      }),
    )
    const [surface, base] = FRONT_SPLIT_OUTPUTS
    return splitStage(
      frontCulls(device, module, 'fsFront', surface, 3, cut, ripples, true),
      frontCulls(device, module, 'fsFrontBase', base, 3, cut, ripples, false, EQUAL_DEPTH),
    )
  }
  // The set of the variant that cuts the water's surface exists where the programs are the variant for a world with exclusion volumes;
  // the shaded variant (`blendFrontShader`'s `shaded`) of a layer that writes its surface (`outputs` past zero).
  return (outputs: FrontOutputs, cut = false, shaded = false) => {
    const at = shaded && outputs > 0 ? outputs + 4 : outputs
    return cut && world.exclusion
      ? (cutSets[at] ??= setOf(outputs, true, at > 3))
      : (sets[at] ??= setOf(outputs, false, at > 3))
  }
}

/** The depth the second pass of a split lit layer tests (`splitStage`): the one the first wrote, equal — written by none. */
const EQUAL_DEPTH = { format: DEPTH_FORMAT, depthCompare: 'equal' } as const

/** The groups a front stage of `outputs` binds past the items': the pass that lights the layer
 *  marks the tiles it writes (`FrontTiles`), through a group of its own; the variant that cuts the
 *  water's surface (`cut`) its table's; with `ripples`, the fine ripples' after them, an empty group at each place left. */
const frontGroupsOf = (
  device: GPUDevice,
  outputs: FrontOutputs,
  cut: boolean,
  ripples: boolean,
) => [
  ...(outputs === 3 ? [frontTileLayout(device)] : cut || ripples ? [emptyLayout(device)] : []),
  ...(cut ? [waterTableLayout(device)] : ripples ? [emptyLayout(device)] : []),
  ...(ripples ? [frontRipplesLayout(device)] : []),
]

/** The culls of `module`'s fragment `entryPoint` writing `written`, on the groups of `outputs`, its depth written where `write`
 *  and tested as `depth` says (near or equal where none: `stageDescriptors`). */
const frontCulls = (
  device: GPUDevice,
  module: () => GPUShaderModule,
  entryPoint: string,
  written: readonly FragmentOutput[],
  outputs: FrontOutputs,
  cut: boolean,
  ripples: boolean,
  write: boolean,
  depth?: typeof EQUAL_DEPTH,
) =>
  stageOfCulls(
    device,
    () => {
      const made = module()
      const fragment = { module: made, entryPoint, targets: fragmentTargets(written) }
      const layout = radianceMarkBlendLayout(device)
      const groups = frontGroupsOf(device, outputs, cut, ripples)
      return stageDescriptors(device, made, layout, fragment, write, groups, depth)
    },
    'Trillion3D front stage',
  )

/** A front stage's module, `make`'s, made once at its first ask: nothing is compiled before. */
function moduleOf(make: () => GPUShaderModule) {
  let made: GPUShaderModule | undefined
  return () => (made ??= make())
}

/**
 * The lit layer's stage on a device that draws it in two passes (`FRONT_SPLIT_OUTPUTS`): the first's culls
 * (`surface`, `at`: the covering depth, the surface, its lobes and the lit tiles, its depth tested near or
 * equal and written, as the one pass's), then the base colour's (`base`: tested equal over that depth,
 * none written), compiled as one — ready once both are, pending while either is, asked, started and
 * prepared together. Over the
 * same runs in the same order, the second keeps at each pixel the fragment the first kept: the same image.
 */
const splitStage = (
  surface: FrontStagePipelines,
  base: FrontStagePipelines,
): FrontStagePipelines => ({
  label: surface.label,
  get ready() {
    return surface.ready && base.ready
  },
  get pending() {
    return surface.pending || base.pending
  },
  ask() {
    surface.ask()
    base.ask()
  },
  start() {
    surface.start()
    base.start()
  },
  prepare: () => Promise.all([surface.prepare(), base.prepare()]),
  at: (rank) => surface.at(rank),
  base,
})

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
