// The first half of every WGSL text the engine hands to `createShaderModule` (`engineShaders.fixture.ts`):
// the pipelines' own programs, the compositions' inputs.
import { TRACED_MESH_WGSL } from '../../modules/deformation/kit.fixture.ts'
import {
  ANIMATION_BANK_WGSL,
  DEFORMATION_COMPUTE_WGSL,
} from '../../modules/deformation/kit.fixture.ts'
import {
  OCCLUSION_BOX_WGSL,
  OCCLUSION_VERDICT_WGSL,
  SMALL_DEPTH_WGSL,
} from '../../visibility/hardwareOcclusion/hardwareOcclusionWgsl.ts'
import { PAGE_STATS_WGSL } from '../../lighting/distanceField/debug/pageStatsWgsl.ts'
import { BEND_WGSL } from '../../modules/shadows/kit.fixture.ts'
import { PRESENT_AT_SHADER } from './presentWgsl.ts'
import { BENCHMARK_WGSL } from '../../modules/benchmark/gpu/kit.fixture.ts'
import { transparentOcclusionShader } from './transparentOcclusionWgsl.ts'
import { DAG_SELECTION_SHADER } from '../../geometry/dag/shader/selectionShader.fixture.ts'
import { HIZ_IMAGE_LEVEL0, HIZ_SHADER, hizBuildShader } from '../../visibility/hiz/gpu/shader.ts'
import { hizWorkSource } from '../../visibility/hiz/gpu/workDepthSource.ts'
import { HIZ_SCENE_DEPTH_SOURCE } from '../../visibility/hiz/gpu/sceneDepthSource.ts'
import { reflectionTraceShader } from '../../modules/reflections/kit.fixture.ts'
import { blendFrontShader, blendFrontSplitShader } from '../../blend/frontStageWgsl.ts'
import {
  OIT_COMBINE_DUAL_WGSL,
  OIT_COMBINE_WGSL,
} from '../../modules/sortedTranslucency/kit.fixture.ts'
import { blendRadianceMarkShader } from '../../blend/radianceMarkWgsl.ts'
import { blendObjectShadowShader } from '../../blend/objectShadow/objectShadowWgsl.ts'
import {
  SHADE_BINS_SHADER,
  SHADE_BINS_SUBGROUP_SHADERS,
} from '../../visibility/shader/shadeBinKernelsWgsl.ts'
import { rasterSource } from '../../visibility/raster/shader.ts'
import { decodePlanSource, decodeSource } from '../../visibility/decode/decodeWgsl.ts'
import { binsSource } from '../../visibility/bins/binsWgsl.ts'
import { measureSource } from '../../geometry/dag/info/measureWgsl.ts'
import { depthExportShader, exportSource } from '../../visibility/raster/exportWgsl.ts'
import { depthSeedSource } from '../../visibility/raster/depthSeedWgsl.ts'
import {
  diceSource,
  planSource,
  seedSource,
  splitSource,
} from '../../modules/displacement/kit.fixture.ts'
import { POST_SHADERS } from './engineShaders.post.fixture.ts'
import { COMPOSE_SHADERS } from './engineShaders.compose.fixture.ts'
import { SURFACE_ATLAS_SHADERS } from './engineShaders.surfaceAtlas.fixture.ts'
import { SCENE_TRACE_SHADERS } from './engineShaders.sceneTrace.fixture.ts'
import { LIGHT_FORMAT_SHADERS } from './engineShaders.lightFormat.fixture.ts'
import { BLUR_SHADERS } from './engineShaders.blur.fixture.ts'
import { FOG_SHADERS, NO_FOG_SPHERE_SHADERS } from './engineShaders.fog.fixture.ts'
import { wpoShaders } from './engineShaders.wpo.fixture.ts'
import { LIT_PASS_SHADERS } from './engineShaders.lighting.fixture.ts'
import { BOUNCE_SHADERS } from './engineShaders.bounce.fixture.ts'
import { OUTLINE_WGSL } from '../../modules/effects/outline/kit.fixture.ts'
import { FRAME_DIFFERENCE_WGSL } from '../../diagnostic/see/frameDifferenceWgsl.ts'
import { GRID_WGSL, GUIDE_WGSL } from '../../modules/guides/kit.fixture.ts'
import { CONTRACT_COMPOSITIONS, UNLIT_COMPOSITIONS } from '../../lighting/deferred/shaders.ts'
import { maskGraphSets } from './engineShaders.mask.fixture.ts'

const compositions = (label: string, sources: Record<string, string>) =>
  Object.fromEntries(Object.entries(sources).map(([input, code]) => [`${label}_${input}`, code]))

/** The engine's own programs and the compositions' inputs, in the order `ENGINE_SHADERS` lists them. */
export const ENGINE_SHADERS_CORE: Record<string, string> = {
  DEFORMATION_COMPUTE_WGSL,
  ANIMATION_BANK_WGSL,
  TRACED_MESH_WGSL,
  PRESENT_AT_SHADER,
  // The hardware benchmark's programs (`../../modules/benchmark/gpu/gpuBenchmark.ts`).
  BENCHMARK_WGSL,
  TRANSPARENT_OCCLUSION: transparentOcclusionShader(),
  DAG_SELECTION_SHADER,
  HIZ_SHADER,
  HIZ_WORK_SHADER: hizBuildShader(HIZ_IMAGE_LEVEL0, hizWorkSource(true)),
  HIZ_WORK_SHADER_NARROW: hizBuildShader(HIZ_IMAGE_LEVEL0, hizWorkSource(false)),
  HIZ_SCENE_DEPTH_SHADER: hizBuildShader(HIZ_IMAGE_LEVEL0, HIZ_SCENE_DEPTH_SOURCE),
  REFLECTION_TRACE_SHADER: reflectionTraceShader(false),
  REFLECTION_TRACE_STATISTICS_SHADER: reflectionTraceShader(true),
  // The transparents' front stage, each of what its pass writes (`blend/frontStage.ts`).
  FRONT_STAGE_DEPTH: blendFrontShader(0),
  FRONT_STAGE_REFLECTING: blendFrontShader(1),
  FRONT_STAGE_LOBED: blendFrontShader(2),
  FRONT_STAGE_LIT: blendFrontShader(3),
  // The lit layer in two passes, on a device that holds fewer colour bytes a sample than its five targets take.
  FRONT_STAGE_LIT_SPLIT: blendFrontSplitShader(),
  // The translucent surfaces' radiance mark (`blend/radianceMarkStage.ts`).
  BLEND_RADIANCE_MARK: blendRadianceMarkShader(),
  // The translucent object shadows' depth stage (`blend/objectShadow/objectShadowStage.ts`).
  BLEND_OBJECT_SHADOW: blendObjectShadowShader(),
  OIT_COMBINE: OIT_COMBINE_WGSL,
  OIT_COMBINE_DUAL: OIT_COMBINE_DUAL_WGSL,
  SHADE_BINS_SHADER,
  SHADE_BINS_SUBGROUP_SHADER: SHADE_BINS_SUBGROUP_SHADERS[64],
  SHADE_BINS_SUBGROUP_32_SHADER: SHADE_BINS_SUBGROUP_SHADERS[32],
  // The visible clusters' decode and its plan, the bins of one coplanar layer and of three, the
  // measure of the clusters' edges.
  DECODE_SHADER: decodeSource(),
  DECODE_PLAN_SHADER: decodePlanSource(),
  BINS_SHADER: binsSource(1),
  BINS_LAYERS_SHADER: binsSource(3),
  CLUSTER_MEASURE_SHADER: measureSource(),
  RASTER: rasterSource(),
  RASTER_WIDE: rasterSource(undefined, undefined, true),
  RASTER_SUBGROUPS: rasterSource(undefined, undefined, false, true),
  RASTER_MASKED: rasterSource(maskGraphSets().camera),
  RASTER_MASKED_WIDE: rasterSource(maskGraphSets().camera, undefined, true),
  RASTER_EXPORT: exportSource(false),
  RASTER_EXPORT_WIDE: exportSource(true),
  RASTER_DEPTH_EXPORT: depthExportShader(true),
  RASTER_DEPTH_EXPORT_NARROW: depthExportShader(false),
  // The hardware depth's seed of the plane of keys, without the 64-bit word (`depthSeed.ts`).
  RASTER_DEPTH_SEED: depthSeedSource(),
  TESSELLATION_SEED: seedSource(),
  TESSELLATION_PLAN: planSource(),
  TESSELLATION_SPLIT: splitSource(),
  TESSELLATION_SPLIT_CLIP: splitSource(true),
  TESSELLATION_DICE: diceSource(),
  TESSELLATION_DICE_WIDE: diceSource(undefined, undefined, true),
  TESSELLATION_DICE_MASKED: diceSource(maskGraphSets().dice),
  ...COMPOSE_SHADERS,
  ...SURFACE_ATLAS_SHADERS,
  ...SCENE_TRACE_SHADERS,
  ...LIGHT_FORMAT_SHADERS,
  ...BOUNCE_SHADERS,
  OCCLUSION_BOX_WGSL,
  OCCLUSION_VERDICT_WGSL,
  SMALL_DEPTH_WGSL,
  PAGE_STATS_WGSL,
  // The contact shadows' march from a light's pixel, its mode a pipeline constant (`modules/shadows/contactShadow/bendPass.ts`).
  BEND_WGSL,
  ...POST_SHADERS,
  ...BLUR_SHADERS,
  ...FOG_SHADERS,
  ...NO_FOG_SPHERE_SHADERS,
  ...wpoShaders(),
  OUTLINE_WGSL,
  FRAME_DIFFERENCE_WGSL,
  GUIDE_WGSL,
  // The guides' ground grid, one triangle over the screen (`modules/guides/guideGridPass.ts`).
  GRID_WGSL,
  ...LIT_PASS_SHADERS,
  ...compositions('COMPOSE', CONTRACT_COMPOSITIONS.plain),
  ...compositions('UNLIT_COMPOSE', UNLIT_COMPOSITIONS.plain),
  ...compositions('COMPOSE_FINISH', CONTRACT_COMPOSITIONS.finish),
}
