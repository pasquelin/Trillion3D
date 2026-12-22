import { CASTER_COLOR_WGSL } from '../../lighting/shadows/pagedShadow/debug/casterColorWgsl.ts'
import {
  ACCUMULATE_WGSL,
  CAST_ARGS_WGSL,
  castInvalidationWgsl,
  FROXEL_ARGS_WGSL,
  FROXEL_BUILD_WGSL,
  PAGED_SHADOW_RENDER_ARGS_WGSL,
  PAGED_SHADOW_THROTTLE_CLEAR_WGSL,
  PAGED_SHADOW_THROTTLE_PROCESS_WGSL,
  PAGED_SHADOW_THROTTLE_UPDATE_WGSL,
  PAGED_SHADOW_VIEW_PROGRAM,
  pagedShadowAtlasBinWgsl,
  pagedShadowAtlasCopyInWgsl,
  pagedShadowAtlasCopyOutWgsl,
  pagedShadowAtlasRasterWgsl,
  pagedShadowBuildPyramidTopWgsl,
  pagedShadowBuildPyramidWgsl,
  pagedShadowDenoiseMarkWgsl,
  pagedShadowDenoiseTilesWgsl,
  pagedShadowDenoiseWgsl,
  pagedShadowDescentWgsl,
  pagedShadowFilterableKernels,
  pagedShadowFroxelPageMarkingWgsl,
  pagedShadowLocalsProjectionWgsl,
  pagedShadowPageManagementKernels,
  pagedShadowPenumbraWgsl,
  pagedShadowPerLightProjectionWgsl,
  pagedShadowPoolPageKernels,
  pagedShadowRenderBinWgsl,
  pagedShadowRenderCandidatesWgsl,
  pagedShadowRenderCastersDoneWgsl,
  pagedShadowRenderCullWgsl,
  pagedShadowRenderRasterWgsl,
  pagedShadowRenderSoftwareWgsl,
  pagedShadowRenderViewsWgsl,
  pagedShadowRenderVoxelWgsl,
  pagedShadowSelectPyramidWgsl,
  pagedShadowSunsProjectionWgsl,
  frontShadowPackWgsl,
  pagedShadowVisualizeLocalsWgsl,
  pagedShadowVisualizePerLightWgsl,
  pagedShadowVisualizeSunsWgsl,
} from '../../modules/shadows/kit.fixture.ts'
import { clipmapVirtualSpaceWgsl } from '../../lighting/shadows/pagedShadow/debug/clipmapVirtual.ts'
import { maskGraphSets } from './engineShaders.mask.fixture.ts'
import {
  pagedShadowMarkingClears,
  pagedShadowResetPageTableWgsl,
  pagedShadowPixelPageMarkingWgsl,
  pagedShadowPageRectInitWgsl,
  pagedShadowClearRasterMarksWgsl,
  pagedShadowCoarseMarkingWgsl,
  pagedShadowDenseMarkingWgsl,
} from '../../lighting/shadows/pagedShadow/markingWgsl.ts'
import {
  pagedShadowTessArgsSource,
  pagedShadowTessSource,
  pagedShadowTessDiceWgsl,
  pagedShadowWindowFillSource,
} from '../../modules/displacement/kit.fixture.ts'
import { pagedShadowPruneLightGridWgsl } from '../../lighting/shadows/pagedShadow/projection/lightGridWgsl.ts'
import { pagedShadowLayout } from '../../lighting/shadows/pagedShadow/layout.ts'
import type { TranslucentShadow } from '../../lighting/direct/shadowWgsl.ts'
import type { LayerMarkSource } from '../../blend/stagePipelines.ts'
import { NO_WPO } from '../../materials/graph/wpoProgram.ts'
import { layerMarksShader } from '../../modules/shadows/pagedShadow/layerMarks/layerMarksWgsl.ts'
import { blendGraphPrograms, waterGraphPrograms } from './engineShaders.blend.fixture.ts'
import { CAST_DIFF_WGSL } from '../../lighting/shadows/casters/castDiffWgsl.ts'

/** A project that samples its translucent surfaces' shadow, its surfaces asking for the rest. */
const ASKED_SHADOW: TranslucentShadow = {
  quality: 0,
  localShadows: false,
  materials: { directionalTrace: true, localTrace: true, local: true },
}
const layerSource = (translucentShadow: TranslucentShadow): LayerMarkSource => ({
  graphs: [],
  offsets: NO_WPO,
  translucentShadow,
})

/** Every paged shadow map module, for the layout the engine makes for one sun
 *  (`../../modules/shadows/pagedShadow/frame/pagedShadowEncode.ts`) at WebGPU's default binding size: the projection
 *  (one module, its kinds specialised by `PAGED_SHADOW_TRACE_KINDS`), the page management with and without
 *  its counters. */
export function pagedShadowVariants() {
  const layoutOptions = { coverMode: 'suns' as const, fullMapCapacity: 127, sunMapCapacity: 35 }
  const layout = pagedShadowLayout(layoutOptions)
  const upper = (name: string) => name.replace(/[A-Z]/g, '_$&').toUpperCase()
  const variants: Record<string, string> = {
    // The shadowed lights' grid, pruned from the view's light grid before the marking.
    PAGED_SHADOW_PRUNE_LIGHT_GRID: pagedShadowPruneLightGridWgsl(),
    PAGED_SHADOW_MARKING_RECTS: pagedShadowPageRectInitWgsl(layout),
    PAGED_SHADOW_MARKING_COARSE: pagedShadowCoarseMarkingWgsl(layout),
    PAGED_SHADOW_MARKING_DENSE: pagedShadowDenseMarkingWgsl(layout),
    PAGED_SHADOW_MARKING_PIXELS: pagedShadowPixelPageMarkingWgsl(layout),
    FROXEL_BUILD_WGSL,
    FROXEL_ARGS_WGSL,
    PAGED_SHADOW_MARKING_FROXELS: pagedShadowFroxelPageMarkingWgsl(layout),
    // The compute throttle's programs: the marking reading each map's own bias, the cull counting the
    // clusters in each map, and the two kernels.
    PAGED_SHADOW_MARKING_PIXELS_THROTTLED: pagedShadowPixelPageMarkingWgsl(layout, true),
    PAGED_SHADOW_MARKING_FROXELS_THROTTLED: pagedShadowFroxelPageMarkingWgsl(layout, true),
    PAGED_SHADOW_THROTTLE_PROCESS: PAGED_SHADOW_THROTTLE_PROCESS_WGSL,
    PAGED_SHADOW_THROTTLE_UPDATE: PAGED_SHADOW_THROTTLE_UPDATE_WGSL,
    // The layers' mark: the project tracing, a surface's own word over graphs, a cut view, and the throttle's.
    PAGED_SHADOW_LAYER_MARKS: layerMarksShader(
      layerSource({ quality: 1, localShadows: true }),
      layout,
      false,
    ),
    PAGED_SHADOW_LAYER_MARKS_GRAPHS: layerMarksShader(
      { ...layerSource(ASKED_SHADOW), graphs: [...blendGraphPrograms(), ...waterGraphPrograms()] },
      layout,
      false,
    ),
    PAGED_SHADOW_LAYER_MARKS_CLIP: layerMarksShader(
      { ...layerSource(ASKED_SHADOW), clipping: 'distance' },
      layout,
      false,
    ),
    PAGED_SHADOW_LAYER_MARKS_CLIP_PIXEL: layerMarksShader(
      { ...layerSource(ASKED_SHADOW), clipping: 'pixel' },
      layout,
      false,
    ),
    PAGED_SHADOW_LAYER_MARKS_THROTTLED: layerMarksShader(layerSource(ASKED_SHADOW), layout, true),
    PAGED_SHADOW_INVALIDATION: castInvalidationWgsl(layout),
    CAST_ARGS_WGSL,
    PAGED_SHADOW_RENDER_CANDIDATES: pagedShadowRenderCandidatesWgsl(),
    PAGED_SHADOW_RENDER_CASTERS_DONE: pagedShadowRenderCastersDoneWgsl(),
    PAGED_SHADOW_RENDER_VIEWS: pagedShadowRenderViewsWgsl(layout),
    PAGED_SHADOW_RENDER_CULL: pagedShadowRenderCullWgsl(layout),
    PAGED_SHADOW_RENDER_CULL_THROTTLED: pagedShadowRenderCullWgsl(layout, true),
    // The cull marking the pages it emits drawn, on a device with ten storage buffers a stage, and
    // the bin that marks none then.
    PAGED_SHADOW_RENDER_CULL_MARKS: pagedShadowRenderCullWgsl(layout, false, true),
    PAGED_SHADOW_RENDER_BIN_UNMARKING: pagedShadowRenderBinWgsl(layout, false, true),
    // The bin placing a bin's records a workgroup at a time, and a subgroup at a time.
    PAGED_SHADOW_RENDER_BIN: pagedShadowRenderBinWgsl(layout),
    PAGED_SHADOW_RENDER_BIN_SUBGROUPS: pagedShadowRenderBinWgsl(layout, true),
    PAGED_SHADOW_RENDER_ARGS_WGSL,
    PAGED_SHADOW_RENDER_RASTER: pagedShadowRenderRasterWgsl(layout),
    PAGED_SHADOW_RENDER_RASTER_MASKED: pagedShadowRenderRasterWgsl(layout, maskGraphSets().shadow),
    PAGED_SHADOW_RENDER_VOXEL: pagedShadowRenderVoxelWgsl(layout),
    // The software half of the raster: plain, masked, and with the lanes' subgroup vote, reading the
    // maps' views the bin laid and, on a device with a ninth storage buffer, their records.
    PAGED_SHADOW_RENDER_SOFTWARE: pagedShadowRenderSoftwareWgsl(layout),
    PAGED_SHADOW_RENDER_SOFTWARE_MASKED: pagedShadowRenderSoftwareWgsl(
      layout,
      maskGraphSets().shadow,
    ),
    PAGED_SHADOW_RENDER_SOFTWARE_SUBGROUPS: pagedShadowRenderSoftwareWgsl(
      layout,
      undefined,
      undefined,
      true,
    ),
    PAGED_SHADOW_RENDER_SOFTWARE_BOUND: pagedShadowRenderSoftwareWgsl(
      layout,
      undefined,
      undefined,
      false,
      true,
    ),
    // Both layers' records in one kernel, binding both pool slices, without and with the projection data.
    PAGED_SHADOW_RENDER_SOFTWARE_MERGED: pagedShadowRenderSoftwareWgsl(
      layout,
      undefined,
      undefined,
      false,
      false,
      true,
    ),
    PAGED_SHADOW_RENDER_SOFTWARE_MERGED_BOUND: pagedShadowRenderSoftwareWgsl(
      layout,
      maskGraphSets().shadow,
      undefined,
      false,
      true,
      true,
    ),
    PAGED_SHADOW_RENDER_SOFTWARE_BOUND_MASKED: pagedShadowRenderSoftwareWgsl(
      layout,
      maskGraphSets().shadow,
      undefined,
      false,
      true,
    ),
    // The shadow views' descent: the camera's descent kernels over the frame's lights.
    PAGED_SHADOW_DESCENT: pagedShadowDescentWgsl(layout),
    // The occlusion pyramid's build: the page selection, the tile levels, the top levels.
    PAGED_SHADOW_OCCLUSION_SELECT: pagedShadowSelectPyramidWgsl(layout),
    PAGED_SHADOW_OCCLUSION_BUILD: pagedShadowBuildPyramidWgsl(layout),
    PAGED_SHADOW_OCCLUSION_TOP: pagedShadowBuildPyramidTopWgsl(layout),
    // And the tile kernel writing levels 0 to 4, on a device with five storage textures a stage, with the
    // top kernel from level 4.
    PAGED_SHADOW_OCCLUSION_BUILD_FIVE: pagedShadowBuildPyramidWgsl(layout, 5),
    PAGED_SHADOW_OCCLUSION_TOP_FIVE: pagedShadowBuildPyramidTopWgsl(layout, 5),
    // The displaced surfaces' patches in the shadow maps: the chain over a view pass's records, the
    // fill of their windows, then the software raster that dices them.
    PAGED_SHADOW_TESSELLATION: pagedShadowTessSource(layout),
    PAGED_SHADOW_TESSELLATION_ARGS: pagedShadowTessArgsSource(),
    PAGED_SHADOW_TESSELLATION_WINDOWS: pagedShadowWindowFillSource(layout),
    PAGED_SHADOW_TESSELLATION_DICE: pagedShadowTessDiceWgsl(layout),
    PAGED_SHADOW_TESSELLATION_DICE_MASKED_GRAPH: pagedShadowTessDiceWgsl(
      layout,
      maskGraphSets().shadowVertex,
    ),
    CAST_DIFF_WGSL,
  }
  // The projection's two passes: the suns', and the local lights' for each format of its mask.
  variants.PAGED_SHADOW_PROJECTION_SUNS = pagedShadowSunsProjectionWgsl(layout)
  // The nearest translucent layer's suns' shares packed into the band its fragments read.
  variants.PAGED_SHADOW_FRONT_SHADOW_PACK = frontShadowPackWgsl()
  for (const format of ['r32uint', 'rg32uint', 'rgba32uint'] as const)
    variants[`PAGED_SHADOW_PROJECTION_LOCALS_${format.toUpperCase()}`] =
      pagedShadowLocalsProjectionWgsl(layout, format)
  // The per-light path's projection (`shadowOnePassProjection` false).
  variants.PAGED_SHADOW_PROJECTION_PER_LIGHT = pagedShadowPerLightProjectionWgsl(layout)
  // The marking's clears (`pagedShadowMarkingClears`): every map's requests, a receiver mask of the suns', every
  // map's tables and flags; and the raster marks'.
  const suns = pagedShadowMarkingClears({ ...layout, coverMode: 'suns' })
  variants.PAGED_SHADOW_MARKING_CLEAR_REQUESTS = pagedShadowResetPageTableWgsl(
    suns.requests.targets,
    layout,
  )
  variants.PAGED_SHADOW_MARKING_CLEAR_RECEIVER = pagedShadowResetPageTableWgsl(
    suns.receiver.targets,
    layout,
  )
  variants.PAGED_SHADOW_MARKING_CLEAR_TABLES = pagedShadowResetPageTableWgsl(
    suns.tables.targets,
    layout,
  )
  variants.PAGED_SHADOW_MARKING_CLEAR_RASTER_MARKS = pagedShadowClearRasterMarksWgsl(layout)
  // The prefiltered distant shadow: its filters, and the suns' projection that reads their merged pool.
  const prefiltered = pagedShadowLayout({ ...layoutOptions, prefilteredDistant: true })
  for (const [name, kernel] of Object.entries(pagedShadowFilterableKernels(prefiltered)))
    variants[`PAGED_SHADOW_PM_${upper(name)}`] = kernel.code
  variants.PAGED_SHADOW_PROJECTION_SUNS_PREFILTERED = pagedShadowSunsProjectionWgsl(prefiltered)
  // The classic shadows (`shadowVirtualEnable` off): the projections that filter the dense maps in place of the soft rays.
  const classic = pagedShadowLayout({ ...layoutOptions, classic: true })
  variants.PAGED_SHADOW_ATLAS_RASTER = pagedShadowAtlasRasterWgsl(classic)
  variants.PAGED_SHADOW_ATLAS_COPY_IN = pagedShadowAtlasCopyInWgsl(classic)
  variants.PAGED_SHADOW_ATLAS_COPY_OUT = pagedShadowAtlasCopyOutWgsl(classic)
  variants.PAGED_SHADOW_ATLAS_BIN = pagedShadowAtlasBinWgsl()
  variants.PAGED_SHADOW_CLIPMAP_VIRTUAL_SPACE = clipmapVirtualSpaceWgsl(layout)
  // The throttle's clear, the stats' accumulation, and the debug views' false colours.
  variants.PAGED_SHADOW_THROTTLE_CLEAR = PAGED_SHADOW_THROTTLE_CLEAR_WGSL
  variants.PAGED_SHADOW_STATS_ACCUMULATE = ACCUMULATE_WGSL
  variants.PAGED_SHADOW_CASTER_COLOR = CASTER_COLOR_WGSL
  variants.PAGED_SHADOW_VIEW = PAGED_SHADOW_VIEW_PROGRAM
  for (const kind of ['sun', 'light', 'r32uint', 'rg32uint', 'rgba32uint'] as const)
    variants[`PAGED_SHADOW_DENOISE_${kind.toUpperCase()}`] = pagedShadowDenoiseWgsl(kind)
  for (const kind of ['sun', 'light', 'r32uint', 'rg32uint', 'rgba32uint'] as const)
    variants[`PAGED_SHADOW_DENOISE_TILES_${kind.toUpperCase()}`] = pagedShadowDenoiseTilesWgsl(kind)
  variants.PAGED_SHADOW_DENOISE_MARK = pagedShadowDenoiseMarkWgsl()
  // The penumbra of the suns of no ray, on the suns' denoise bindings.
  variants.PAGED_SHADOW_PENUMBRA = pagedShadowPenumbraWgsl()
  variants.PAGED_SHADOW_VISUALIZE_SUNS = pagedShadowVisualizeSunsWgsl(layout)
  variants.PAGED_SHADOW_VISUALIZE_LOCALS = pagedShadowVisualizeLocalsWgsl(layout)
  variants.PAGED_SHADOW_VISUALIZE_PER_LIGHT = pagedShadowVisualizePerLightWgsl(layout)
  // The pool that holds the overdraw view's slice: the raster counting into it, and the views reading it.
  const overdraw = pagedShadowLayout({ ...layoutOptions, overdraw: true })
  variants.PAGED_SHADOW_RENDER_RASTER_OVERDRAW = pagedShadowRenderRasterWgsl(overdraw)
  variants.PAGED_SHADOW_RENDER_VOXEL_OVERDRAW = pagedShadowRenderVoxelWgsl(overdraw)
  variants.PAGED_SHADOW_RENDER_SOFTWARE_OVERDRAW = pagedShadowRenderSoftwareWgsl(
    overdraw,
    undefined,
    undefined,
    false,
    false,
    false,
    true,
  )
  variants.PAGED_SHADOW_VISUALIZE_SUNS_OVERDRAW = pagedShadowVisualizeSunsWgsl(overdraw)
  variants.PAGED_SHADOW_VISUALIZE_LOCALS_OVERDRAW = pagedShadowVisualizeLocalsWgsl(overdraw)
  variants.PAGED_SHADOW_VISUALIZE_PER_LIGHT_OVERDRAW = pagedShadowVisualizePerLightWgsl(overdraw)
  variants.PAGED_SHADOW_PROJECTION_SUNS_CLASSIC = pagedShadowSunsProjectionWgsl(classic)
  variants.PAGED_SHADOW_PROJECTION_LOCALS_CLASSIC = pagedShadowLocalsProjectionWgsl(
    classic,
    'rg32uint',
  )
  // The same, under the shadow the hair strands cast on the surfaces (the `hair` cut).
  variants.PAGED_SHADOW_PROJECTION_SUNS_CLASSIC_HAIR = pagedShadowSunsProjectionWgsl(
    classic,
    'gbuffer',
    true,
  )
  variants.PAGED_SHADOW_PROJECTION_LOCALS_CLASSIC_HAIR = pagedShadowLocalsProjectionWgsl(
    classic,
    'rg32uint',
    'gbuffer',
    false,
    true,
  )
  variants.PAGED_SHADOW_PROJECTION_PER_LIGHT_HAIR = pagedShadowPerLightProjectionWgsl(classic, true)
  // The programs the layout changes: the cull and the descent asking the request bits, the three
  // page markings, the page management.
  variants.PAGED_SHADOW_RENDER_CULL_PREFILTERED = pagedShadowRenderCullWgsl(prefiltered)
  variants.PAGED_SHADOW_DESCENT_PREFILTERED = pagedShadowDescentWgsl(prefiltered)
  variants.PAGED_SHADOW_MARKING_COARSE_PREFILTERED = pagedShadowCoarseMarkingWgsl(prefiltered)
  variants.PAGED_SHADOW_MARKING_DENSE_PREFILTERED = pagedShadowDenseMarkingWgsl(prefiltered)
  variants.PAGED_SHADOW_MARKING_PIXELS_PREFILTERED = pagedShadowPixelPageMarkingWgsl(prefiltered)
  variants.PAGED_SHADOW_MARKING_FROXELS_PREFILTERED = pagedShadowFroxelPageMarkingWgsl(prefiltered)
  for (const [pageLayout, suffix] of [
    [layout, ''],
    [prefiltered, '_PREFILTERED'],
  ] as const)
    for (const stats of [false, true]) {
      const kernels = {
        ...pagedShadowPoolPageKernels(pageLayout, { stats }),
        ...pagedShadowPageManagementKernels(pageLayout),
      }
      for (const [name, kernel] of Object.entries(kernels))
        variants[`PAGED_SHADOW_PM_${upper(name)}${suffix}${stats ? '_STATS' : ''}`] = kernel.code
    }
  return variants
}
