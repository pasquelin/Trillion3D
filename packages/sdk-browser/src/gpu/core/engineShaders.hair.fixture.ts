// The hair strands' passes' WGSL texts of `ENGINE_SHADERS`: the tangents, the bounds of the instances and of
// the macro groups, the transmittance of the ribbons and its resolve, the tiles, the raster of the visibility samples
// and the clear of them, and the compaction, each in the forms the device picks (the 64-bit maximum or two phases, two,
// four or eight samples a pixel), the visibility by the hardware raster and its resolve, the materials of the samples, the depth of the nearest strand and the patch of
// the surfaces, and the shadow maps' marking and projection over the strands.
import { screenStageShader } from '../../modules/bounce/kit.fixture.ts'
import {
  ADD_INDIRECT_WGSL,
  ADD_NODE_WGSL,
  ALLOCATE_PAGE_INDEX_WGSL,
  ALLOCATE_PAGES_WGSL,
  ARGS_WGSL,
  binnedWgsl,
  CLEAR_PAGES_WGSL,
  CLEAR_TARGETS_WGSL,
  clearWgsl,
  compactWgsl,
  DEBUG_ATLAS_WGSL,
  DEBUG_LINES_DRAW_WGSL,
  DEBUG_LINES_GPU_WGSL,
  debugVoxelWgsl,
  DEEP_SHADOW_ALLOCATE_WGSL,
  DEEP_SHADOW_MASK_WGSL,
  DEEP_SHADOW_RASTER_WGSL,
  FEEDBACK_WGSL,
  FORWARD_BIN_WGSL,
  FORWARD_CLEAR_WGSL,
  FORWARD_CULL_WGSL,
  FORWARD_DEPTH_GRID_WGSL,
  FORWARD_GATHER_WGSL,
  forwardRasterWgsl,
  GROUP_BOUNDS_WGSL,
  HAIR_COVERAGE_COUNT_WGSL,
  HAIR_COVERAGE_MAP_WGSL,
  HAIR_MARKED_DEPTH_WGSL,
  HAIR_DEPTH_OVERRIDE_WGSL,
  HAIR_DEPTH_WGSL,
  HAIR_GBUFFER_WRITE,
  HAIR_LUT_WGSL,
  hairComposeWgsl,
  hairEnvKernel,
  hairEnvSkyProgram,
  hairGbufferOverrideWgsl,
  hairGbufferWgsl,
  hairLightPassWgsl,
  hairSkyAoWgsl,
  hairSkyPassWgsl,
  hairStaticLightWgsl,
  hairSurfaceShadowWgsl,
  MACRO_BOUNDS_WGSL,
  MARK_VALID_WGSL,
  MATERIAL_WGSL,
  MIP_ARGS_WGSL,
  MIP_WGSL,
  MSAA_FILL_WGSL,
  MSAA_WGSL,
  msaaResolveWgsl,
  NODE_ARGS_WGSL,
  rasterWgsl,
  CURVE_DRAWING_BINNING_WGSL,
  CURVE_DRAWING_CLUSTER_CULL_WGSL,
  CURVE_DRAWING_COMPACTION_WGSL,
  CURVE_DRAWING_COMPOSE_WGSL,
  CURVE_DRAWING_HZB_WGSL,
  CURVE_DRAWING_INDIRECT_ARGS_WGSL,
  CURVE_DRAWING_INSTANCE_CULL_WGSL,
  CURVE_DRAWING_RASTER_WGSL,
  CURVE_DRAWING_SCENE_TILE_DEPTH_WGSL,
  RESOLVE_WGSL,
  SAMPLE_COVERAGE_WGSL,
  SUBGROUP_TILES_WGSL,
  TANGENT_WGSL,
  TRANSMITTANCE_WGSL,
  VOXEL_INJECT_WGSL,
  VOXEL_RASTER_WGSL,
  voxelTransmittanceWgsl,
  WORKGROUP_TILES_WGSL,
} from '../../modules/hair/kit.fixture.ts'
import { FULL_CONTRACT } from '../../lighting/deferred/contractCuts.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { pagedShadowLayout } from '../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowPixelPageMarkingWgsl } from '../../lighting/shadows/pagedShadow/markingWgsl.ts'
import {
  pagedShadowLocalsProjectionWgsl,
  pagedShadowSunsProjectionWgsl,
} from '../../modules/shadows/kit.fixture.ts'
import { WORD_LIGHT_FORMAT } from './lightAtlasFormat.ts'

const COUNTS = [2, 4, 8] as const

/** The raster, its clear and the compaction of each sample count, with and without the 64-bit maximum. */
const perCount = () =>
  Object.fromEntries(
    COUNTS.flatMap((samples) =>
      [true, false].flatMap((wide) => {
        const form = `${samples}_${wide ? 'WIDE' : 'SPLIT'}`
        return [
          [`HAIR_RASTER_${form}`, rasterWgsl(samples, wide)],
          [`HAIR_CLEAR_SAMPLES_${form}`, clearWgsl(samples, wide)],
          [`HAIR_MSAA_RESOLVE_${form}`, msaaResolveWgsl(samples, wide)],
          [`HAIR_COMPACT_${form}`, compactWgsl(samples, wide)],
          [`HAIR_BINNED_${form}`, binnedWgsl(samples, wide)],
        ]
      }),
    ),
  ) as Record<string, string>

/** The shadow maps' marking and projection over the strands (input `strands`), for the layout the engine
 *  makes for one sun. */
const shadowMaps = () => {
  const layout = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 })
  return {
    HAIR_PAGED_SHADOW_MARKING: pagedShadowPixelPageMarkingWgsl(
      layout,
      false,
      false,
      false,
      'strands',
    ),
    HAIR_PAGED_SHADOW_MARKING_THROTTLED: pagedShadowPixelPageMarkingWgsl(
      layout,
      false,
      false,
      true,
      'strands',
    ),
    HAIR_PAGED_SHADOW_PROJECTION_SUNS: pagedShadowSunsProjectionWgsl(layout, 'strands'),
    HAIR_PAGED_SHADOW_PROJECTION_LOCALS: pagedShadowLocalsProjectionWgsl(
      layout,
      'rg32uint',
      'strands',
    ),
  }
}

/** The environment's kernels: each integration, gathering from the probe cache (a stage of the view probes' pass) and from the sky light. */
const environmentKernels = () =>
  Object.fromEntries(
    (['sh', 'adhoc', 'uniform'] as const).flatMap((mode) => [
      [
        `HAIR_ENVIRONMENT_${mode.toUpperCase()}_CACHE`,
        screenStageShader(
          { side: 8, samples: [4, 4], light: WORD_LIGHT_FORMAT },
          hairEnvKernel(mode, 'cache'),
        ),
      ],
      [`HAIR_ENVIRONMENT_${mode.toUpperCase()}_SKY`, hairEnvSkyProgram(mode)],
    ]),
  ) as Record<string, string>

export const HAIR_SHADERS: Record<string, string> = {
  HAIR_TANGENTS: TANGENT_WGSL,
  HAIR_GROUP_BOUNDS: GROUP_BOUNDS_WGSL,
  HAIR_MACRO_BOUNDS: MACRO_BOUNDS_WGSL,
  HAIR_TRANSMITTANCE: TRANSMITTANCE_WGSL,
  HAIR_TRANSMITTANCE_RESOLVE: RESOLVE_WGSL,
  HAIR_CLEAR_TARGETS: CLEAR_TARGETS_WGSL,
  HAIR_COVERAGE_COUNT: HAIR_COVERAGE_COUNT_WGSL,
  HAIR_COVERAGE_MAP: HAIR_COVERAGE_MAP_WGSL,
  HAIR_FORWARD_CULL: FORWARD_CULL_WGSL,
  HAIR_FORWARD_DEPTH_GRID: FORWARD_DEPTH_GRID_WGSL,
  HAIR_FORWARD_BIN: FORWARD_BIN_WGSL,
  HAIR_FORWARD_GATHER: FORWARD_GATHER_WGSL,
  HAIR_FORWARD_DEPTH_RASTER: forwardRasterWgsl(false),
  HAIR_FORWARD_COLOR_RASTER: forwardRasterWgsl(true),
  HAIR_FORWARD_CLEAR: FORWARD_CLEAR_WGSL,
  CURVE_DRAWING_HZB: CURVE_DRAWING_HZB_WGSL,
  CURVE_DRAWING_SCENE_TILE_DEPTH: CURVE_DRAWING_SCENE_TILE_DEPTH_WGSL,
  CURVE_DRAWING_INSTANCE_CULL: CURVE_DRAWING_INSTANCE_CULL_WGSL,
  CURVE_DRAWING_CLUSTER_CULL: CURVE_DRAWING_CLUSTER_CULL_WGSL,
  CURVE_DRAWING_INDIRECT_ARGS: CURVE_DRAWING_INDIRECT_ARGS_WGSL,
  CURVE_DRAWING_BINNING: CURVE_DRAWING_BINNING_WGSL,
  CURVE_DRAWING_COMPACTION: CURVE_DRAWING_COMPACTION_WGSL,
  CURVE_DRAWING_RASTER: CURVE_DRAWING_RASTER_WGSL,
  CURVE_DRAWING_COMPOSE: CURVE_DRAWING_COMPOSE_WGSL,
  HAIR_MSAA: MSAA_WGSL,
  HAIR_MSAA_FILL: MSAA_FILL_WGSL,
  HAIR_MARKED_DEPTH: HAIR_MARKED_DEPTH_WGSL,
  HAIR_DEBUG_LINES_DRAW: DEBUG_LINES_DRAW_WGSL,
  HAIR_DEBUG_LINES_GPU: DEBUG_LINES_GPU_WGSL,
  HAIR_DEBUG_ATLAS: DEBUG_ATLAS_WGSL,
  HAIR_DEBUG_VOXELS: debugVoxelWgsl(false),
  HAIR_DEBUG_VOXELS_MIP: debugVoxelWgsl(true),
  HAIR_DEPTH_OVERRIDE: HAIR_DEPTH_OVERRIDE_WGSL,
  HAIR_GBUFFER_OVERRIDE_PLACEHOLDER: hairGbufferOverrideWgsl(HAIR_GBUFFER_WRITE.placeholder),
  HAIR_GBUFFER_OVERRIDE_NORMAL: hairGbufferOverrideWgsl(HAIR_GBUFFER_WRITE.normal),
  HAIR_GBUFFER_OVERRIDE_FULL: hairGbufferOverrideWgsl(HAIR_GBUFFER_WRITE.full),
  HAIR_LUT: HAIR_LUT_WGSL,
  HAIR_LIGHT: wgslModule(hairLightPassWgsl({ ...FULL_CONTRACT, lobeless: true })),
  HAIR_SKY_AO: hairSkyAoWgsl,
  HAIR_SURFACE_SHADOW: hairSurfaceShadowWgsl,
  ...environmentKernels(),
  HAIR_STATIC_LIGHT: hairStaticLightWgsl,
  HAIR_COMPOSE: wgslModule(hairComposeWgsl(true)),
  HAIR_COMPOSE_NO_FOG_SPHERE: wgslModule(hairComposeWgsl(false)),
  HAIR_SKY: wgslModule(hairSkyPassWgsl(false)),
  HAIR_SKY_CUBED: wgslModule(hairSkyPassWgsl(true)),
  HAIR_DEEP_SHADOW_ALLOCATE: DEEP_SHADOW_ALLOCATE_WGSL,
  HAIR_DEEP_SHADOW_RASTER: DEEP_SHADOW_RASTER_WGSL,
  HAIR_DEEP_SHADOW_MASK: DEEP_SHADOW_MASK_WGSL,
  HAIR_VOXEL_ALLOCATE_PAGE_INDEX: ALLOCATE_PAGE_INDEX_WGSL,
  HAIR_VOXEL_MARK_VALID: MARK_VALID_WGSL,
  HAIR_VOXEL_ALLOCATE_PAGES: ALLOCATE_PAGES_WGSL,
  HAIR_VOXEL_ADD_NODE: ADD_NODE_WGSL,
  HAIR_VOXEL_ADD_INDIRECT: ADD_INDIRECT_WGSL,
  HAIR_VOXEL_FEEDBACK: FEEDBACK_WGSL,
  HAIR_VOXEL_CLEAR_PAGES: CLEAR_PAGES_WGSL,
  HAIR_VOXEL_RASTER: VOXEL_RASTER_WGSL,
  HAIR_VOXEL_INJECT: VOXEL_INJECT_WGSL,
  HAIR_VOXEL_MIP_ARGS: MIP_ARGS_WGSL,
  HAIR_VOXEL_MIP: MIP_WGSL,
  HAIR_VOXEL_TRANSMITTANCE: voxelTransmittanceWgsl(false, false),
  HAIR_VOXEL_TRANSMITTANCE_MIP: voxelTransmittanceWgsl(true, false),
  HAIR_VOXEL_TRANSMITTANCE_SUPERSAMPLED: voxelTransmittanceWgsl(false, true),
  HAIR_VOXEL_TRANSMITTANCE_MIP_SUPERSAMPLED: voxelTransmittanceWgsl(true, true),
  HAIR_MATERIAL: MATERIAL_WGSL,
  HAIR_SAMPLE_COVERAGE: SAMPLE_COVERAGE_WGSL,
  HAIR_ONLY_DEPTH: hairGbufferWgsl(false),
  HAIR_SURFACE: hairGbufferWgsl(true),
  HAIR_DEPTH: HAIR_DEPTH_WGSL,
  ...shadowMaps(),
  HAIR_TILES: WORKGROUP_TILES_WGSL,
  HAIR_TILES_SUBGROUPS: SUBGROUP_TILES_WGSL,
  HAIR_TILE_ARGS: ARGS_WGSL,
  HAIR_NODE_ARGS: NODE_ARGS_WGSL,
  ...perCount(),
}
