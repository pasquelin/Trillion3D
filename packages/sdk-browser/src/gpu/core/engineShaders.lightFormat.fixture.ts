// The WGSL text of `ENGINE_SHADERS` that depends on the format an atlas of light is stored in (`lightAtlasFormat.ts`): the passes that write or read the probe cache's final maps
// and the surface atlas's direct, indirect and final light (and every pass whose rays read that final light at their hits), in each format but the word format, which the main
// list holds (`CACHE_FILTER_PROGRAM`, `CACHE_FIXUP_PROGRAM`, `FIELD_IRRADIANCE_MAPS`, `FIELD_GATHER`, `SURFACE_ATLAS_*`).
import {
  cacheFilterProgram,
  cacheFixupProgram,
  cacheSplatProgramOf,
  cacheTracedProgramOf,
  cacheTraceProgramOf,
  irradianceProgram,
  occlusionProgram,
  raysShader,
  reservoirTraceProgram,
  screenStageShader,
  traceGiProgram,
  traceMeshShader,
  traceSceneShader,
  traceTracedShader,
} from '../../modules/bounce/kit.fixture.ts'
import { hairEnvKernel } from '../../modules/hair/kit.fixture.ts'
import { fieldGatherProgram } from '../../lighting/bounce/diffuseGrid/gatherWgsl.ts'
import { reflectionTraceShader } from '../../modules/reflections/kit.fixture.ts'
import { combineWgsl } from '../../lighting/surfaceAtlas/lighting/combineWgsl.ts'
import { directProgramOf } from '../../lighting/surfaceAtlas/lighting/directWgsl.ts'
import { radiosityFilterProgramOf } from '../../lighting/surfaceAtlas/lighting/radiosityFilterWgsl.ts'
import { radiosityIntegrateProgramOf } from '../../lighting/surfaceAtlas/lighting/radiosityIntegrateWgsl.ts'
import {
  radiosityTraceProgramOf,
  radiosityTracedProgramOf,
} from '../../lighting/surfaceAtlas/lighting/radiosityTraceWgsl.ts'
import {
  stochasticShadeProgramOf,
  stochasticTemporalProgramOf,
} from '../../lighting/surfaceAtlas/lighting/stochasticWgsl.ts'
import {
  lightsProgramOf,
  resampleLightingProgramOf,
  resampleProgramOf,
} from '../../lighting/surfaceAtlas/copyWgsl.ts'
import { probeCacheProgram } from '../../lighting/reflections/probeCache/wgsl.ts'
import { sceneVisualizeWgsl } from '../../lighting/surfaceAtlas/sceneDebug/sceneVisualizeWgsl.ts'
import {
  cursorImprintPreviewWgsl,
  cursorImprintWgsl,
} from '../../lighting/surfaceAtlas/sceneDebug/cursorImprintWgsl.ts'
import { radianceProbeDrawWgsl } from '../../lighting/surfaceAtlas/sceneDebug/radianceProbesWgsl.ts'
import {
  OVERVIEW_TILES,
  VISUALIZE_MODE,
  visualizeTracesScene,
} from '../../lighting/surfaceAtlas/visualizeModes.ts'
import type { LightAtlasFormat } from './lightAtlasFormat.ts'
import { WORD_LIGHT_FORMAT } from './lightAtlasFormat.ts'

/** The modes that trace the scene (`visualizeTracesScene`), the overview modes drawing the tiles of these. */
const SCENE_MODES = Object.values(VISUALIZE_MODE).filter(
  (mode) => mode !== VISUALIZE_MODE.none && !(mode in OVERVIEW_TILES) && visualizeTracesScene(mode),
)

/** The layer modes the imprint preview shows, and those of them that read the light in the format. */
const CURSOR_IMPRINT_MODES = [
  VISUALIZE_MODE.albedo,
  VISUALIZE_MODE.normals,
  VISUALIZE_MODE.emissive,
  VISUALIZE_MODE.directLighting,
  VISUALIZE_MODE.indirectLighting,
] as readonly number[]
const LIGHT_READ_MODES = [
  VISUALIZE_MODE.directLighting,
  VISUALIZE_MODE.indirectLighting,
] as readonly number[]

/** The formats of light but the word format. */
export const FORMATS: readonly LightAtlasFormat[] = ['rg11b10ufloat', 'rgba16float', 'rgba32float']

/** The passes whose text depends on the format, taken in the word format too, which the list holds for none of them. */
const EVERY_FORMAT: readonly LightAtlasFormat[] = [WORD_LIGHT_FORMAT, ...FORMATS]

/** The modes of the scene view taken in a format: every mode in the word format, and those whose text reads the light in the format (the scene, the coverage, the direct and the indirect light) in the others. */
const sceneModesOf = (format: LightAtlasFormat) =>
  format === WORD_LIGHT_FORMAT
    ? SCENE_MODES
    : SCENE_MODES.filter((mode) =>
        (
          [
            VISUALIZE_MODE.scene,
            VISUALIZE_MODE.surfaceAtlas,
            VISUALIZE_MODE.directLighting,
            VISUALIZE_MODE.indirectLighting,
          ] as readonly number[]
        ).includes(mode),
      )

export const LIGHT_FORMAT_SHADERS: Record<string, string> = Object.fromEntries([
  ...EVERY_FORMAT.flatMap((format) => [
    [`RESERVOIR_TRACE_${format}`, reservoirTraceProgram(format)],
    [`PROBE_CACHE_${format}`, probeCacheProgram(format)],
    ...sceneModesOf(format).map((mode) => [
      `SCENE_VISUALIZE_${format}_${mode}`,
      sceneVisualizeWgsl(format, mode, false, false, false),
    ]),
    ...sceneModesOf(format).map((mode) => [
      `SCENE_VISUALIZE_FILTERED_MIP_${format}_${mode}`,
      sceneVisualizeWgsl(format, mode, false, false, true),
    ]),
    [`RADIANCE_PROBE_DRAW_${format}`, radianceProbeDrawWgsl(format)],
    [`CURSOR_IMPRINT_${format}`, cursorImprintWgsl(format, false)],
    [`CURSOR_IMPRINT_FILTERED_MIP_${format}`, cursorImprintWgsl(format, true)],
    ...CURSOR_IMPRINT_MODES.filter(
      (mode) => format === WORD_LIGHT_FORMAT || LIGHT_READ_MODES.includes(mode),
    ).map((mode) => [
      `CURSOR_IMPRINT_PREVIEW_${format}_${mode}`,
      cursorImprintPreviewWgsl(format, mode, false),
    ]),
  ]),
  ...FORMATS.flatMap(formatPrograms),
])

/** The passes whose word-format text the main list holds under its own name (`CACHE_FILTER_PROGRAM`
 *  …), made in `format`, in one order whatever the format: an entry's twin in the word format is
 *  the entry of the same rank of `formatPrograms(WORD_LIGHT_FORMAT)`. */
export function formatPrograms(format: LightAtlasFormat): (readonly [string, string])[] {
  return [
    [`CACHE_FILTER_${format}`, cacheFilterProgram(format)],
    [`CACHE_FIXUP_${format}`, cacheFixupProgram(format)],
    [`FIELD_IRRADIANCE_MAPS_${format}`, irradianceProgram(8, format)],
    [`FIELD_GATHER_${format}`, fieldGatherProgram(format)],
    [`VIEW_PROBE_RAYS_${format}`, raysShader(8, 8, [4, 4], format)],
    [`VIEW_PROBE_TRACE_SCENE_${format}`, traceSceneShader(8, [4, 4], false, [], format, false)],
    [
      `VIEW_PROBE_TRACE_SCENE_FILTERED_MIP_${format}`,
      traceSceneShader(8, [4, 4], false, [], format, true),
    ],
    [`VIEW_PROBE_TRACE_SCENE_FOG_${format}`, traceSceneShader(8, [4, 4], true, [], format, false)],
    [`VIEW_PROBE_TRACE_MESHES_${format}`, traceMeshShader(8, [4, 4], false, format)],
    // The same where a probe is traced once in a period of images.
    [
      `VIEW_PROBE_TRACE_SCENE_AMORTIZED_${format}`,
      traceSceneShader(8, [4, 4], false, [], format, false, true),
    ],
    [
      `VIEW_PROBE_TRACE_MESHES_AMORTIZED_${format}`,
      traceMeshShader(8, [4, 4], false, format, true),
    ],
    // A stage of the view probes' pass, which reads the cache in the format (`screenStageShader`): the strands' environment's.
    [
      `HAIR_ENVIRONMENT_SH_CACHE_${format}`,
      screenStageShader({ side: 8, samples: [4, 4], light: format }, hairEnvKernel('sh', 'cache')),
    ],
    [`TRANSLUCENT_BOUNCE_TRACE_${format}`, traceGiProgram('rgba16float', format, false)],
    [
      `TRANSLUCENT_BOUNCE_TRACE_FILTERED_MIP_${format}`,
      traceGiProgram('rgba16float', format, true),
    ],
    [`CACHE_TRACE_${format}`, cacheTraceProgramOf(format, false)],
    [`CACHE_TRACE_FILTERED_MIP_${format}`, cacheTraceProgramOf(format, true)],
    [`CACHE_SPLAT_${format}`, cacheSplatProgramOf(format)],
    [`FIELD_OCCLUSION_MAPS_${format}`, occlusionProgram(8, format, false)],
    [`FIELD_OCCLUSION_MAPS_FILTERED_MIP_${format}`, occlusionProgram(8, format, true)],
    [`CACHE_TRACED_${format}`, cacheTracedProgramOf(format)],
    [`VIEW_PROBE_TRACE_TRIANGLES_${format}`, traceTracedShader(8, [4, 4], false, format)],
    [`REFLECTION_TRACE_${format}`, reflectionTraceShader(false, false, 'none', format)],
    [
      `REFLECTION_TRACE_FILTERED_MIP_${format}`,
      reflectionTraceShader(false, false, 'none', format, undefined, undefined, undefined, true),
    ],
    [`REFLECTION_TRACE_HARDWARE_${format}`, reflectionTraceShader(false, true, 'none', format)],
    [`SURFACE_ATLAS_RESAMPLE_${format}`, resampleProgramOf(false, format)],
    [`SURFACE_ATLAS_RESAMPLE_LIGHTING_${format}`, resampleLightingProgramOf(false, format)],
    [
      `SURFACE_ATLAS_RESAMPLE_LIGHTING_COMPRESSED_${format}`,
      resampleLightingProgramOf(true, format),
    ],
    [`SURFACE_ATLAS_LIGHTS_${format}`, lightsProgramOf(format)],
    [`SURFACE_ATLAS_DIRECT_${format}`, directProgramOf('grey', format)],
    [`SURFACE_ATLAS_STOCHASTIC_SHADE_${format}`, stochasticShadeProgramOf('grey', format)],
    [`SURFACE_ATLAS_STOCHASTIC_TEMPORAL_${format}`, stochasticTemporalProgramOf(format)],
    [`SURFACE_ATLAS_COMBINE_${format}`, combineWgsl(false, format)],
    [`SURFACE_ATLAS_COMBINE_COMPRESSED_${format}`, combineWgsl(true, format)],
    [`SURFACE_ATLAS_RADIOSITY_TRACE_${format}`, radiosityTraceProgramOf(format, false)],
    [`SURFACE_ATLAS_RADIOSITY_TRACE_FILTERED_MIP_${format}`, radiosityTraceProgramOf(format, true)],
    [`SURFACE_ATLAS_RADIOSITY_TRACED_${format}`, radiosityTracedProgramOf(format)],
    [`SURFACE_ATLAS_RADIOSITY_FILTER_${format}`, radiosityFilterProgramOf(format)],
    [`SURFACE_ATLAS_RADIOSITY_INTEGRATE_${format}`, radiosityIntegrateProgramOf(format)],
  ]
}
