// The WGSL text of `ENGINE_SHADERS` that depends on the format an atlas of light is stored in (`lightAtlasFormat.ts`): the passes that write or read the radiance cache's final maps
// and the surface cache's direct, indirect and final light (and every pass whose rays read that final light at their hits), in each format but the word format, which the main
// list holds (`CACHE_FILTER_PROGRAM`, `CACHE_FIXUP_PROGRAM`, `FIELD_IRRADIANCE_MAPS`, `FIELD_GATHER`, `SURFACE_CACHE_*`).
import { cacheFilterProgram } from '../../lighting/bounce/cache/cacheFilterWgsl.ts'
import { cacheFixupProgram } from '../../lighting/bounce/cache/cacheFixupWgsl.ts'
import { fieldGatherProgram } from '../../lighting/bounce/irradianceField/gatherWgsl.ts'
import {
  irradianceProgram,
  occlusionProgram,
} from '../../lighting/bounce/irradianceField/mapsWgsl.ts'
import { raysShader } from '../../lighting/bounce/screen/importanceWgsl.ts'
import { traceMeshShader } from '../../lighting/bounce/screen/traceMeshWgsl.ts'
import { traceSceneShader } from '../../lighting/bounce/screen/traceSceneWgsl.ts'
import { screenStageShader } from '../../lighting/bounce/screen/stageShader.ts'
import { hairEnvKernel } from '../../hair/envWgsl.ts'
import { traceGiProgram } from '../../lighting/translucencyGi/traceWgsl.ts'
import {
  cacheSplatProgramOf,
  cacheTraceProgramOf,
  cacheTracedProgramOf,
} from '../../lighting/bounce/cache/cacheTraceWgsl.ts'
import { traceTracedShader } from '../../lighting/bounce/screen/traceTracedWgsl.ts'
import { reflectionTraceShader } from '../../lighting/reflections/trace/trace.ts'
import { combineWgsl } from '../../lighting/surfaceCache/lighting/combineWgsl.ts'
import { directProgramOf } from '../../lighting/surfaceCache/lighting/directWgsl.ts'
import { radiosityFilterProgramOf } from '../../lighting/surfaceCache/lighting/radiosityFilterWgsl.ts'
import { radiosityIntegrateProgramOf } from '../../lighting/surfaceCache/lighting/radiosityIntegrateWgsl.ts'
import {
  radiosityTraceProgramOf,
  radiosityTracedProgramOf,
} from '../../lighting/surfaceCache/lighting/radiosityTraceWgsl.ts'
import {
  stochasticShadeProgramOf,
  stochasticTemporalProgramOf,
} from '../../lighting/surfaceCache/lighting/stochasticWgsl.ts'
import {
  lightsProgramOf,
  resampleLightingProgramOf,
  resampleProgramOf,
} from '../../lighting/surfaceCache/copyWgsl.ts'
import { reservoirTraceProgram } from '../../lighting/bounce/reservoirGather/traceWgsl.ts'
import { radianceCacheProgram } from '../../lighting/reflections/radianceCache/wgsl.ts'
import { sceneVisualizeWgsl } from '../../lighting/surfaceCache/sceneDebug/sceneVisualizeWgsl.ts'
import {
  cursorCardPreviewWgsl,
  cursorCardWgsl,
} from '../../lighting/surfaceCache/sceneDebug/cursorCardWgsl.ts'
import { radianceProbeDrawWgsl } from '../../lighting/surfaceCache/sceneDebug/radianceProbesWgsl.ts'
import {
  OVERVIEW_TILES,
  VISUALIZE_MODE,
  visualizeTracesScene,
} from '../../lighting/surfaceCache/visualizeModes.ts'
import type { LightAtlasFormat } from './lightAtlasFormat.ts'
import { WORD_LIGHT_FORMAT } from './lightAtlasFormat.ts'

/** The modes that trace the scene (`visualizeTracesScene`), the overview modes drawing the tiles of these. */
const SCENE_MODES = Object.values(VISUALIZE_MODE).filter(
  (mode) => mode !== VISUALIZE_MODE.none && !(mode in OVERVIEW_TILES) && visualizeTracesScene(mode),
)

/** The layer modes the card preview shows, and those of them that read the light in the format. */
const CURSOR_CARD_MODES = [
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
            VISUALIZE_MODE.surfaceCache,
            VISUALIZE_MODE.directLighting,
            VISUALIZE_MODE.indirectLighting,
          ] as readonly number[]
        ).includes(mode),
      )

export const LIGHT_FORMAT_SHADERS: Record<string, string> = Object.fromEntries([
  ...EVERY_FORMAT.flatMap((format) => [
    [`RESERVOIR_TRACE_${format}`, reservoirTraceProgram(format)],
    [`RADIANCE_CACHE_${format}`, radianceCacheProgram(format)],
    ...sceneModesOf(format).map((mode) => [
      `SCENE_VISUALIZE_${format}_${mode}`,
      sceneVisualizeWgsl(format, mode, false, false, false),
    ]),
    ...sceneModesOf(format).map((mode) => [
      `SCENE_VISUALIZE_FILTERED_MIP_${format}_${mode}`,
      sceneVisualizeWgsl(format, mode, false, false, true),
    ]),
    [`RADIANCE_PROBE_DRAW_${format}`, radianceProbeDrawWgsl(format)],
    [`CURSOR_CARD_${format}`, cursorCardWgsl(format, false)],
    [`CURSOR_CARD_FILTERED_MIP_${format}`, cursorCardWgsl(format, true)],
    ...CURSOR_CARD_MODES.filter(
      (mode) => format === WORD_LIGHT_FORMAT || LIGHT_READ_MODES.includes(mode),
    ).map((mode) => [
      `CURSOR_CARD_PREVIEW_${format}_${mode}`,
      cursorCardPreviewWgsl(format, mode, false),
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
    [`SCREEN_PROBE_RAYS_${format}`, raysShader(8, 8, [4, 4], format)],
    [`SCREEN_PROBE_TRACE_SCENE_${format}`, traceSceneShader(8, [4, 4], false, [], format, false)],
    [
      `SCREEN_PROBE_TRACE_SCENE_FILTERED_MIP_${format}`,
      traceSceneShader(8, [4, 4], false, [], format, true),
    ],
    [
      `SCREEN_PROBE_TRACE_SCENE_FOG_${format}`,
      traceSceneShader(8, [4, 4], true, [], format, false),
    ],
    [`SCREEN_PROBE_TRACE_MESHES_${format}`, traceMeshShader(8, [4, 4], false, format)],
    // A stage of the screen probes' pass, which reads the cache in the format (`screenStageShader`): the strands' environment's.
    [
      `HAIR_ENVIRONMENT_SH_CACHE_${format}`,
      screenStageShader({ side: 8, samples: [4, 4], light: format }, hairEnvKernel('sh', 'cache')),
    ],
    [`TRANSLUCENCY_GI_TRACE_${format}`, traceGiProgram('rgba16float', format, false)],
    [`TRANSLUCENCY_GI_TRACE_FILTERED_MIP_${format}`, traceGiProgram('rgba16float', format, true)],
    [`CACHE_TRACE_${format}`, cacheTraceProgramOf(format, false)],
    [`CACHE_TRACE_FILTERED_MIP_${format}`, cacheTraceProgramOf(format, true)],
    [`CACHE_SPLAT_${format}`, cacheSplatProgramOf(format)],
    [`FIELD_OCCLUSION_MAPS_${format}`, occlusionProgram(8, format, false)],
    [`FIELD_OCCLUSION_MAPS_FILTERED_MIP_${format}`, occlusionProgram(8, format, true)],
    [`CACHE_TRACED_${format}`, cacheTracedProgramOf(format)],
    [`SCREEN_PROBE_TRACE_TRIANGLES_${format}`, traceTracedShader(8, [4, 4], false, format)],
    [`REFLECTION_TRACE_${format}`, reflectionTraceShader(false, false, 'none', format)],
    [
      `REFLECTION_TRACE_FILTERED_MIP_${format}`,
      reflectionTraceShader(false, false, 'none', format, undefined, undefined, undefined, true),
    ],
    [`REFLECTION_TRACE_HARDWARE_${format}`, reflectionTraceShader(false, true, 'none', format)],
    [`SURFACE_CACHE_RESAMPLE_${format}`, resampleProgramOf(false, format)],
    [`SURFACE_CACHE_RESAMPLE_LIGHTING_${format}`, resampleLightingProgramOf(false, format)],
    [
      `SURFACE_CACHE_RESAMPLE_LIGHTING_COMPRESSED_${format}`,
      resampleLightingProgramOf(true, format),
    ],
    [`SURFACE_CACHE_LIGHTS_${format}`, lightsProgramOf(format)],
    [`SURFACE_CACHE_DIRECT_${format}`, directProgramOf('grey', format)],
    [`SURFACE_CACHE_STOCHASTIC_SHADE_${format}`, stochasticShadeProgramOf('grey', format)],
    [`SURFACE_CACHE_STOCHASTIC_TEMPORAL_${format}`, stochasticTemporalProgramOf(format)],
    [`SURFACE_CACHE_COMBINE_${format}`, combineWgsl(false, format)],
    [`SURFACE_CACHE_COMBINE_COMPRESSED_${format}`, combineWgsl(true, format)],
    [`SURFACE_CACHE_RADIOSITY_TRACE_${format}`, radiosityTraceProgramOf(format, false)],
    [`SURFACE_CACHE_RADIOSITY_TRACE_FILTERED_MIP_${format}`, radiosityTraceProgramOf(format, true)],
    [`SURFACE_CACHE_RADIOSITY_TRACED_${format}`, radiosityTracedProgramOf(format)],
    [`SURFACE_CACHE_RADIOSITY_FILTER_${format}`, radiosityFilterProgramOf(format)],
    [`SURFACE_CACHE_RADIOSITY_INTEGRATE_${format}`, radiosityIntegrateProgramOf(format)],
  ]
}
