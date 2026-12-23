/**
 * THE SAMPLED LIGHTS KIT'S TILE AND TRACE PIPELINES, made once for a device by `createSampledLights` (`sampledLights.ts`): the tiles'
 * classification, the compaction of the rays and the clearing of the samples (`createTileStages`), then the rays' traces
 * (`createTraceStages`). Each is made in the order the kit always made them.
 */
import { startedComputeStage } from '../../gpu/core/computeStages.ts'
import { hasFloat32Filterable } from '../../gpu/core/float32Filterable.ts'
import { madeOnce as lazily } from '../../gpu/core/madeOnce.ts'
import { reflectionLayout } from '../../lighting/rays/view/layouts.ts'
import { SAMPLED_TILE } from '../../lighting/lightSampling/parameters.ts'
import type { StageMaker } from './stageMaker.ts'
import { COMPACT_ARGS_ENTRY, COMPACT_ENTRY, compactArgsWgsl, compactWgsl } from './compactWgsl.ts'
import { SOFTWARE_TRACE_ENTRY, softwareTraceWgsl } from './softwareTraceWgsl.ts'
import { PAGED_SHADOW_TRACE_ENTRY, pagedShadowTraceSamplesWgsl } from './pagedShadowTraceWgsl.ts'
import { SCREEN_TRACE_ENTRY, screenTraceWgsl } from './screenTraceWgsl.ts'
import { CLEAR_RESOLVED_ENTRY, clearResolvedWgsl } from './clearResolvedWgsl.ts'
import { FILTER_HASH_ENTRY, filterHashWgsl, HASH_ENTRY, hashWgsl } from './hashWgsl.ts'
import { HAIR_SURFACE_TRACE_ENTRY, hairSurfaceTraceWgsl } from './hairSurfaceTraceWgsl.ts'
import { CLEAR_ENTRY, clearSamplesWgsl } from './samplingWgsl.ts'
import {
  TILE_ARGS_ENTRY,
  TILE_BITMASK_ENTRY,
  TILE_LISTS_ENTRY,
  tileArgsWgsl,
  tileBitmaskWgsl,
  tileListsWgsl,
} from './tileWgsl.ts'
import {
  FRONT_TILE_ARGS_ENTRY,
  FRONT_TILE_LIST_ENTRY,
  frontTileArgsWgsl,
  frontTileListWgsl,
} from './frontTilesWgsl.ts'

/** The kit's group layouts these pipelines are made over, by the names `makeLayouts` gives them. */
type StageLayouts = Record<
  | 'frontList'
  | 'args'
  | 'bitmaskListed'
  | 'bitmask'
  | 'lists'
  | 'hash'
  | 'filterHash'
  | 'compact'
  | 'compactArgs'
  | 'clearResolved'
  | 'clear'
  | 'trace'
  | 'pagedShadow'
  | 'software'
  | 'hairTrace',
  GPUBindGroupLayout
>

/** The words of the strands' march's settings (`HairTraceSettings`). */
const HAIR_TRACE_SETTINGS_WORDS = 4

/** The nearest translucent layer's: the list of the tiles its pass marked, the arguments over it and the bits of those tiles alone. */
const frontTileStages = (layouts: StageLayouts, stage: StageMaker) => ({
  list: stage(
    layouts.frontList,
    frontTileListWgsl(),
    FRONT_TILE_LIST_ENTRY,
    'Trillion3D sampled front tiles',
  ),
  args: stage(
    layouts.args,
    frontTileArgsWgsl(),
    FRONT_TILE_ARGS_ENTRY,
    'Trillion3D sampled front tiles args',
  ),
  bitmask: stage(
    layouts.bitmaskListed,
    tileBitmaskWgsl(true),
    TILE_BITMASK_ENTRY,
    'Trillion3D sampled front tile bits',
  ),
})

/** The view's own: the tiles' bits, their lists in the view and the downsampled view over `listsModule`, the arguments over them and the hashes. */
const fixedTileStages = (
  layouts: StageLayouts,
  stage: StageMaker,
  listsModule: GPUShaderModule,
) => ({
  bitmask: stage(
    layouts.bitmask,
    tileBitmaskWgsl(),
    TILE_BITMASK_ENTRY,
    'Trillion3D sampled tile bits',
  ),
  listView: stage(layouts.lists, listsModule, TILE_LISTS_ENTRY, 'Trillion3D sampled tiles', {
    DOWNSAMPLED: 0,
  }),
  listDown: stage(layouts.lists, listsModule, TILE_LISTS_ENTRY, 'Trillion3D sampled down tiles', {
    DOWNSAMPLED: 1,
  }),
  args: stage(layouts.args, tileArgsWgsl(), TILE_ARGS_ENTRY, 'Trillion3D sampled tiles args'),
  hash: stage(layouts.hash, hashWgsl(), HASH_ENTRY, 'Trillion3D sampled hash'),
  filterHash: stage(
    layouts.filterHash,
    filterHashWgsl(),
    FILTER_HASH_ENTRY,
    'Trillion3D sampled hash filter',
  ),
})

/** The compaction of the rays, one list and its arguments a slot, over the shared `compactModule` and `compactArgsModule`. */
const compactStages = (
  layouts: StageLayouts,
  stage: StageMaker,
  compactModule: GPUShaderModule,
  compactArgsModule: GPUShaderModule,
) =>
  [0, 1, 2].map((slot) => ({
    list: stage(layouts.compact, compactModule, COMPACT_ENTRY, 'Trillion3D sampled compact', {
      MODE: slot,
    }),
    args: stage(
      layouts.compactArgs,
      compactArgsModule,
      COMPACT_ARGS_ENTRY,
      'Trillion3D sampled compact args',
      { SLOT: slot },
    ),
  }))

/** The pipelines of the tiles' classification, of the compaction of the rays and of the clearing of the samples. */
export function createTileStages(
  device: GPUDevice,
  layouts: StageLayouts,
  stage: StageMaker,
  front: boolean,
) {
  const listsModule = device.createShaderModule({
    label: 'Trillion3D sampled tiles',
    code: tileListsWgsl(),
  })
  const compactModule = device.createShaderModule({
    label: 'Trillion3D sampled compact',
    code: compactWgsl(),
  })
  const compactArgsModule = device.createShaderModule({
    label: 'Trillion3D sampled compact args',
    code: compactArgsWgsl(),
  })
  return {
    frontTiles: front ? frontTileStages(layouts, stage) : undefined,
    fixed: fixedTileStages(layouts, stage, listsModule),
    compacts: compactStages(layouts, stage, compactModule, compactArgsModule),
    clearResolved: stage(
      layouts.clearResolved,
      clearResolvedWgsl(),
      CLEAR_RESOLVED_ENTRY,
      'Trillion3D sampled clear resolved',
      { TILE_MODE: SAMPLED_TILE.empty },
    ),
    clears: stage(layouts.clear, clearSamplesWgsl(), CLEAR_ENTRY, 'Trillion3D sampled clear', {
      TILE_MODE: SAMPLED_TILE.empty,
    }),
  }
}

/** The traces of a view whose pixels hold several closures, compiled at the first image that has one: their rays leave the normal of the closure the pixel is lit as. */
function closureTraceStages(
  device: GPUDevice,
  failed: (error: unknown) => void,
  layouts: StageLayouts,
) {
  const traceClosures = lazily(() =>
    startedComputeStage(
      device,
      [layouts.trace, reflectionLayout(device)],
      screenTraceWgsl(true),
      SCREEN_TRACE_ENTRY,
      'Trillion3D sampled screen trace, several closures',
      failed,
    ),
  )
  const pagedShadowClosures = [false, true].map((classic) =>
    lazily(() =>
      startedComputeStage(
        device,
        [layouts.pagedShadow, reflectionLayout(device)],
        pagedShadowTraceSamplesWgsl(classic, true),
        PAGED_SHADOW_TRACE_ENTRY,
        'Trillion3D sampled map trace, several closures',
        failed,
      ),
    ),
  )
  return { traceClosures, pagedShadowClosures }
}

/** The strands' voxels march of the surfaces' rays (`hairSurfaceTraceWgsl.ts`), its pipeline made at the first image that has hair to trace, and its settings' block. */
function hairVoxelTrace(
  device: GPUDevice,
  failed: (error: unknown) => void,
  layouts: StageLayouts,
) {
  // Group 1 is the reflection group, whose depth pyramid and view the march starts from.
  const hairTrace = lazily(() =>
    startedComputeStage(
      device,
      [layouts.hairTrace, reflectionLayout(device)],
      hairSurfaceTraceWgsl(),
      HAIR_SURFACE_TRACE_ENTRY,
      'Trillion3D sampled hair voxel trace',
      failed,
    ),
  )
  const hairTraceSettings = device.createBuffer({
    label: 'Trillion3D sampled hair voxel trace settings',
    size: HAIR_TRACE_SETTINGS_WORDS * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  return {
    hairTrace,
    hairTraceSettings,
    /** The strands' march's settings, written at each image that marches them. */
    hairTraceWords: new Float32Array(HAIR_TRACE_SETTINGS_WORDS),
  }
}

/** The pipelines of the rays' traces: the screen's, the maps' (virtual and classic), the distance field's and, made at the first image that has hair to trace, the strands' voxels'. */
export function createTraceStages(
  device: GPUDevice,
  failed: (error: unknown) => void,
  layouts: StageLayouts,
) {
  const traceStage = startedComputeStage(
    device,
    [layouts.trace, reflectionLayout(device)],
    screenTraceWgsl(),
    SCREEN_TRACE_ENTRY,
    'Trillion3D sampled screen trace',
    failed,
  )
  // The trace through the maps reads them as the virtual maps, or, with the classic shadow maps, by the classic filter.
  const pagedShadowStages = [false, true].map((classic) =>
    startedComputeStage(
      device,
      [layouts.pagedShadow, reflectionLayout(device)],
      pagedShadowTraceSamplesWgsl(classic),
      PAGED_SHADOW_TRACE_ENTRY,
      'Trillion3D sampled map trace',
      failed,
    ),
  )
  const { traceClosures, pagedShadowClosures } = closureTraceStages(device, failed, layouts)
  const softwareStage = startedComputeStage(
    device,
    [layouts.software, reflectionLayout(device)],
    softwareTraceWgsl(hasFloat32Filterable(device.features)),
    SOFTWARE_TRACE_ENTRY,
    'Trillion3D sampled software trace',
    failed,
  )
  return {
    traceStage,
    traceClosures,
    pagedShadowStages,
    pagedShadowClosures,
    softwareStage,
    ...hairVoxelTrace(device, failed, layouts),
  }
}
