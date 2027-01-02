import { closureClassifyWgsl } from '../../modules/reflections/kit.fixture.ts'
import { REWRITE_CODE } from '../../lighting/deferred/surfaceRewriteWgsl.ts'
import { SKY_SHADERS } from './engineShaders.sky.fixture.ts'
import { LIGHTING_SHADERS } from './engineShaders.lighting.fixture.ts'
import { TAA_SHADERS } from './engineShaders.taa.fixture.ts'
import { closureTilesWgsl } from '../../visibility/closureTiles/closureTilesWgsl.ts'
import { integrateShader, tileShader } from '../../modules/bounce/kit.fixture.ts'
import { closureFlagsWgsl } from '../../lighting/reflections/closureFlags.ts'
import { pagedShadowVariants } from './engineShaders.pagedShadow.fixture.ts'
import { BLEND_SHADERS } from './engineShaders.blend.fixture.ts'
import { DEBRIS_PLACE_WGSL } from '../../physics/debris/kit.fixture.ts'
import { HAIR_SHADERS } from './engineShaders.hair.fixture.ts'
import {
  BLADE_ARGS_WGSL,
  BLADE_DRAW_WGSL,
  BLADE_SEED_WGSL,
  BLADE_SHADOW_CELLS_WGSL,
  BLADE_SHADOW_PAGES_WGSL,
  grassLayWgsl,
  pushUpdateWgsl,
} from '../../modules/terrain/kit.fixture.ts'
import { DENSITY_VOLUME_SHADERS } from './engineShaders.densityVolumes.fixture.ts'
import { BODY_SHADOW_SHADERS } from './engineShaders.bodyShadows.fixture.ts'
import { PATH_TRACING_SHADERS } from '../../modules/pathTracing/kit.fixture.ts'
import { copyShaders } from './engineShaders.copies.fixture.ts'
import { POSED_SHADERS } from './engineShaders.posed.fixture.ts'
import { RECT_LIGHT_ATLAS_SHADERS } from './engineShaders.rectLightAtlas.fixture.ts'
import { TOON_SHADERS } from './engineShaders.toon.fixture.ts'
import { HIT_SHADING_SHADERS } from './engineShaders.hitShading.fixture.ts'
import { SKY_LIGHT_TRACED_SHADERS } from './engineShaders.skyLightTraced.fixture.ts'
import { SAMPLED_LIGHTS_SHADERS } from './engineShaders.manyLights.fixture.ts'
import { SCREEN_SPACE_TRACING_SHADERS } from './engineShaders.screenSpaceTracing.fixture.ts'
import { PLANAR_REFLECTION_SHADERS } from './engineShaders.planarReflection.fixture.ts'
import { REFLECTION_DEBUG_SHADERS } from './engineShaders.reflectionDebug.fixture.ts'
import { MARKED_DEPTH_SHADERS } from './engineShaders.markedDepth.fixture.ts'
import { POST_MATERIAL_SHADERS } from './engineShaders.postMaterial.fixture.ts'
import { DECAL_SHADERS } from './engineShaders.decal.fixture.ts'
import { markWgsl } from '../../modules/marks/kit.fixture.ts'
import { PREVIEW_SHADERS } from './engineShaders.preview.fixture.ts'
import { BLEND_SHADER } from './shaderTexts.fixture.ts'
import {
  SUN_SHADOW_WGSL,
  waterCopyShader,
  waterFogCopyShader,
  waterMaskShader,
  causticDrawShader,
  causticReachShader,
  rippleImageShader,
  waterBedMotionWgsl,
  waterLevelShader,
  waterMoversWgsl,
  waterTileKernels,
} from '../../modules/water/kit.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import {
  DIAGNOSTIC_SHADE_WGSL,
  diagnosticVisWgsl,
} from '../../diagnostic/experiments/gpuGeometry.ts'
import { lightTilesShader } from '../../lighting/tiles/shader.ts'
import { MATERIAL_MIP_WGSL, materialFloatMipWgsl } from '../../materials/texture/mipsWgsl.ts'
import { BC6H_ENCODE_CODE } from '../../materials/texture/bc6hWgsl.ts'
import { SHADE_SHADER, shadeShader } from '../../visibility/shader/shadeWgsl.ts'
import { visShader, visXrayShader } from '../../visibility/shader/visWgsl.ts'
import { VIS_SHADER } from '../../visibility/shader/visShader.fixture.ts'
import { visVoxelShader } from '../../visibility/shader/visVoxelWgsl.ts'
import { BLEND_EXPAND_SHADER } from '../../blend/expand/expandWgsl.ts'
import { BLEND_ORDER_SHADER } from '../../blend/order/orderWgsl.ts'
import { BLEND_VERDICT_SHADER } from '../../blend/verdict/verdictWgsl.ts'
import { DISPLAY_FILTER_SHADER } from '../../blend/display/displayFilterWgsl.ts'
import { GATHER_WGSL, REDUCE_WGSL } from '../../modules/virtualTextures/kit.fixture.ts'
import { PAGE_LINK_WGSL, PAGE_TRANSCODE_WGSL } from '../../geometry/pages/install/transcodeWgsl.ts'
import { TILE_SORT_WGSL } from '../../materials/virtual/evictSortWgsl.ts'
import { TRANSPARENT_COMPACT_SHADER } from '../../blend/transparent/shader.ts'
import { PARTICLE_SHADERS } from './engineShaders.particles.fixture.ts'
import { groundCoverProgram, surfaceGraphProgram } from './engineShaders.surfaceGraph.fixture.ts'
import { maskGraphSets } from './engineShaders.mask.fixture.ts'
import { ENGINE_SHADERS_CORE } from './engineShaders.core.fixture.ts'

/**
 * Every WGSL text the engine hands to `createShaderModule`, by its module's name, each variant a
 * pass can compile under its own name: the diagnostic and transmissive additions, the DAG's external-
 * reference screen error, each composition input. A pass that sizes its text (`transparentOcclusionShader`,
 * the paged shadow maps by their layout) is taken at one size: its size is no name.
 */
export const ENGINE_SHADERS: Record<string, string> = {
  ...ENGINE_SHADERS_CORE,
  LIGHT_TILES_SHADER: lightTilesShader(),
  ...TAA_SHADERS,
  // The tiles that hold several closures a pixel (`visibility/closureTiles`).
  CLOSURE_TILES: closureTilesWgsl(),
  // The flags of a closure past the first, read by its traced reflections (`lighting/reflections/closureFlags.ts`).
  CLOSURE_FLAGS: closureFlagsWgsl(),
  // The classification of the tiles of a closure past the first over its overflow tiles (`modules/reflections/trace/closureClassify.ts`).
  CLOSURE_CLASSIFY: closureClassifyWgsl(),
  // The view probes' integration of the overflow tiles of the closures past the first: their
  // classification and their integration (`tileShader`, `integrateShader`,
  // `modules/bounce/viewProbes/integratePassWgsl.ts`).
  VIEW_PROBE_TILE_OVERFLOW: tileShader(1, 0, [4, 4], true),
  VIEW_PROBE_INTEGRATE_OVERFLOW: integrateShader(1, 1, 0, [4, 4], false, false, 1, true, true),
  MATERIAL_MIP_WGSL,
  // The mips and the turn of a page's half floats and floats (`materials/texture/mipsWgsl.ts`).
  MATERIAL_HALF_MIP_WGSL: materialFloatMipWgsl('rgba16float'),
  MATERIAL_FLOAT_MIP_WGSL: materialFloatMipWgsl('rgba32float'),
  // A page's floats encoded into a pool of BC6H blocks (`materials/virtual/scratchBlocks.ts`).
  BC6H_ENCODE_CODE,
  VIS_SHADER,
  VIS_DIAGNOSTIC: visShader({ diagnostic: diagnosticVisWgsl(false) }),
  VIS_DIAGNOSTIC_WIDE: visShader({ diagnostic: diagnosticVisWgsl(true), wide: true }),
  VIS_XRAY_SHADER: visXrayShader(),
  VIS_VOXEL_SHADER: visVoxelShader(),
  VIS_WIDE: visShader({ wide: true }),
  VIS_MASKED_WIDE: visShader({ masks: maskGraphSets().camera, wide: true }),
  VIS_VOXEL_WIDE: visVoxelShader(undefined, undefined, true),
  SHADE_SHADER,
  SHADE_DIAGNOSTIC: shadeShader({ diagnostic: DIAGNOSTIC_SHADE_WGSL }),
  SHADE_DISPLACED: shadeShader({ displaced: true }),
  SHADE_GRAPH: shadeShader({ graph: surfaceGraphProgram() }),
  SHADE_GRAPH_DISPLACED: shadeShader({ graph: surfaceGraphProgram(), displaced: true }),
  SHADE_GRAPH_UNLIT: shadeShader({ graph: surfaceGraphProgram(false) }),
  SHADE_GROUND_COVER: shadeShader({ graph: groundCoverProgram() }),
  BLEND_SHADER,
  WATER_COPY: waterCopyShader(),
  WATER_FOG_COPY: waterFogCopyShader(true),
  WATER_FOG_COPY_NO_FOG_SPHERE: waterFogCopyShader(false),
  WATER_MASK: waterMaskShader(),
  WATER_SUN_SHADOW: wgslModule(SUN_SHADOW_WGSL),
  WATER_TILES: waterTileKernels(false),
  WATER_TILES_WAVED: waterTileKernels(true),
  WATER_BED_MOTION: waterBedMotionWgsl(),
  WATER_MOVERS: waterMoversWgsl(),
  WATER_CAUSTIC_DRAW: causticDrawShader(),
  WATER_CAUSTIC_DRAW_RIPPLES: causticDrawShader(true),
  WATER_RIPPLE_IMAGE: rippleImageShader(),
  WATER_CAUSTIC_REACH: causticReachShader(),
  WATER_LEVEL: waterLevelShader(),
  DISPLAY_FILTER_SHADER,
  ...BLEND_SHADERS,
  ...HAIR_SHADERS,
  ...DENSITY_VOLUME_SHADERS,
  ...BODY_SHADOW_SHADERS,
  ...PATH_TRACING_SHADERS,
  ...copyShaders(),
  ...POSED_SHADERS,
  ...RECT_LIGHT_ATLAS_SHADERS,
  ...TOON_SHADERS,
  ...HIT_SHADING_SHADERS,
  ...SKY_LIGHT_TRACED_SHADERS,
  ...SAMPLED_LIGHTS_SHADERS,
  ...SCREEN_SPACE_TRACING_SHADERS,
  ...PLANAR_REFLECTION_SHADERS,
  ...MARKED_DEPTH_SHADERS,
  ...POST_MATERIAL_SHADERS,
  ...DECAL_SHADERS,
  // The tyre marks' one program (`../../modules/marks/markWgsl.ts`).
  MARKS_WGSL: markWgsl(),
  // The grass blades' seeding and its arguments (`../../modules/terrain/grass/blades/seedWgsl.ts`),
  // their raster (`bladeWgsl.ts`), their push field's pass (`pushWgsl.ts`), the fine grass it lays
  // (`layWgsl.ts`) and their shadows' two programs (`shadowWgsl.ts`).
  BLADE_SEED_WGSL,
  BLADE_ARGS_WGSL,
  BLADE_DRAW_WGSL,
  PUSH_UPDATE_WGSL: pushUpdateWgsl(),
  GRASS_LAY_WGSL: grassLayWgsl(),
  BLADE_SHADOW_PAGES_WGSL,
  BLADE_SHADOW_CELLS_WGSL,
  ...PREVIEW_SHADERS,
  DEBRIS_PLACE_WGSL,
  BLEND_EXPAND_SHADER,
  BLEND_ORDER_SHADER,
  BLEND_VERDICT_SHADER,
  REDUCE_WGSL,
  GATHER_WGSL,
  PAGE_TRANSCODE_WGSL,
  PAGE_LINK_WGSL,
  TILE_SORT_WGSL,
  TRANSPARENT_COMPACT_SHADER,
  ...PARTICLE_SHADERS,
  ...pagedShadowVariants(),
  SURFACE_REWRITE_CODE: REWRITE_CODE,
  ...SKY_SHADERS,
  ...LIGHTING_SHADERS,
  ...REFLECTION_DEBUG_SHADERS,
  // The modules the project switch makes (`../clipDistances.ts`): the plane's distance, or the pixel's test.
  VIS_CLIP: visShader({ clipping: 'distance' }),
  VIS_MASKED: visShader({ masks: maskGraphSets().camera }),
  VIS_MASKED_CLIP_PIXEL: visShader({ clipping: 'pixel', masks: maskGraphSets().camera }),
  VIS_CLIP_PIXEL: visShader({ clipping: 'pixel' }),
  VIS_XRAY_CLIP: visXrayShader('distance'),
  VIS_XRAY_CLIP_PIXEL: visXrayShader('pixel'),
  VIS_VOXEL_CLIP: visVoxelShader('distance'),
}
