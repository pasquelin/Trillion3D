import { ANIMATION_RULES } from '../contracts/animationOptions.ts'
import { FOLIAGE_RULES } from '../contracts/foliageOptions.ts'
import { AMBIENT_OCCLUSION_RULES } from '../contracts/ambientOcclusionOptions.ts'
import { AMBIENT_CUBEMAP_RULES } from '../contracts/ambientCubemapOptions.ts'
import { CUBE_CAPTURE_RULES } from '../contracts/cubeCaptureOptions.ts'
import { BLOOM_RULES } from '../contracts/bloomRules.ts'
import { COLOR_GRADING_RULES } from '../contracts/colorGradingOptions.ts'
import { CUT_RULES } from '../contracts/cutOptions.ts'
import { DEPTH_OF_FIELD_RULES } from '../contracts/depthOfFieldRules.ts'
import { FIELD_SKY_OCCLUSION_RULES } from '../contracts/fieldSkyOcclusionOptions.ts'
import { DYNAMIC_RESOLUTION_RULES } from '../contracts/dynamicResolutionOptions.ts'
import { EXPOSURE_RULES } from '../contracts/exposureOptions.ts'
import { FILM_RULES } from '../contracts/filmOptions.ts'
import { GAUSSIAN_BLUR_RULES } from '../contracts/gaussianBlurRules.ts'
import { WORLD_FIELD_RULES } from '../contracts/worldFieldOptions.ts'
import { HAIR_STRANDS_RULES } from '../contracts/hairStrandsOptions.ts'
import { MARKED_DEPTH_RULES } from '../contracts/markedDepthOptions.ts'
import { MARKS_RULES } from '../contracts/marksOptions.ts'
import { VEHICLE_SOUNDS_RULES } from '../contracts/vehicleSoundsOptions.ts'
import { POST_PROCESS_MATERIAL_RULES } from '../contracts/postProcessMaterialOptions.ts'
import { DENSITY_VOLUME_RULES } from '../contracts/densityVolumeOptions.ts'
import { HIZ_RULES } from '../contracts/hizOptions.ts'
import { LIGHT_PATTERN_RULES } from '../contracts/lightPatternOptions.ts'
import { LIGHT_PROFILE_RULES } from '../contracts/lightProfileOptions.ts'
import { LIGHT_SHAPE_RULES } from '../contracts/lightShapeOptions.ts'
import { RECT_LIGHT_ATLAS_RULES } from '../contracts/rectLightAtlasOptions.ts'
import { SIMPLE_LIGHT_RULES } from '../contracts/simpleLightOptions.ts'
import { MOTION_BLUR_RULES } from '../contracts/motionBlurOptions.ts'
import { RASTER_RULES } from '../contracts/rasterOptions.ts'
import { REFLECTION_RULES } from '../contracts/reflectionOptions.ts'
import { LIGHT_DATA_PACKING_RULES } from '../contracts/lightDataPackingOptions.ts'
import { RAY_TRACING_RULES } from '../contracts/rayTracingOptions.ts'
import { CLOSURE_RULES } from '../contracts/closureOptions.ts'
import { MESH_FIELD_TRACE_RULES } from '../contracts/meshFieldTraceOptions.ts'
import { SCREEN_SPACE_TRACING_RULES } from '../contracts/screenSpaceTracingOptions.ts'
import { THIN_WATER_RULES } from '../contracts/thinWaterOptions.ts'
import { SHADING_RULES } from '../contracts/shadingOptions.ts'
import { SAMPLED_LIGHTS_RULES } from '../contracts/sampledLightsOptions.ts'
import { PATH_TRACING_RULES } from '../contracts/pathTracingOptions.ts'
import { SEPARATE_TRANSLUCENCY_RULES } from '../contracts/separateTranslucencyOptions.ts'
import { SHADOW_RULES } from '../contracts/shadowOptions.ts'
import type { SettingRule, SettingValues } from '../contracts/settingRules.ts'
import { SUBSURFACE_SCATTERING_RULES } from '../contracts/subsurfaceScatteringOptions.ts'
import { STREAMING_RULES } from '../contracts/streamingOptions.ts'
import { SURFACE_ATLAS_RULES } from '../contracts/surfaceAtlasOptions.ts'
import { TEMPORAL_RULES } from '../contracts/temporalOptions.ts'
import { TEXTURE_FILTERING_RULES } from '../contracts/textureFilteringOptions.ts'
import { TESSELLATION_RULES } from '../contracts/tessellationOptions.ts'
import { ORDER_INDEPENDENT_TRANSLUCENCY_RULES } from '../contracts/orderIndependentTranslucencyOptions.ts'
import { TRANSLUCENT_LIGHT_VOLUME_RULES } from '../contracts/translucentLightVolumeOptions.ts'
import { TRANSLUCENT_BOUNCE_RULES } from '../contracts/translucentBounceOptions.ts'
import { VOLUMETRIC_FOG_RULES } from '../contracts/volumetricFogOptions.ts'
import { BAKED_LIGHT_VOLUME_RULES } from '../contracts/bakedLightVolumeOptions.ts'
import { WORLD_STREAMING_RULES } from '../contracts/worldStreamingOptions.ts'
import { WIND_RULES } from '../contracts/windOptions.ts'
import { LOADING_RULES } from '../contracts/loadingOptions.ts'
import { VIEW_PROBE_RULES } from '../bounce/viewProbeOptions.ts'
import { SKY_QUALITY_RULES, SKY_QUALITY_RULES_BY_GROUP } from '../modules/sky/engine.ts'
import type { UnionToIntersection } from './joined.ts'
import type { QualityGroup } from './renderSettings.ts'

/** The rules the world's registry holds: every kind but a vector, which no registry entry types. */
export type RegistryRule = Exclude<SettingRule, { readonly kind: 'vector' }>
/** A family's rules, by field. */
export type FamilyRules = Readonly<Record<string, RegistryRule>>

/**
 * What a family of settings declared by rule is, beside its rules, for every surface that lists
 * the families: the world's registry (`group`, `groups`), its accessors (`member`, `world`) and the
 * session's writers, which `setterOf` names.
 */
interface SettingFamily {
  /** The family's settings, by field. */
  readonly rules: FamilyRules
  /** The quality group whose levels write the family's settings in the registry; `null` where the
   *  family spreads over several (`groups`). */
  readonly group: QualityGroup | null
  /** The family's rules by the quality group whose levels write them, where it has more than one. */
  readonly groups?: Readonly<Partial<Record<QualityGroup, FamilyRules>>>
  /** The name of its accessor on the world when it is not the family's own. */
  readonly member?: string
  /** Which of the world's two documented accessor interfaces carries it (`worldSceneTypes.ts`,
   *  `worldImageTypes.ts`); none for a family the world reads only to open a session. */
  readonly world?: 'scene' | 'image'
  /** The family's settings are written by a method of their own each, not by `setterOf` its name
   *  taking `(field, value)`: the cluster raster's two (`session/world/ruledSwitches.ts`,
   *  `api/ruleApi.ts`). */
  readonly named?: true
}
/** A table of families by name. */
export type FamilyTable = Readonly<Record<string, SettingFamily>>

/**
 * The families of settings declared by rule, one row each, in the order they are read and written.
 * The world's registry entries (`session/world/settings.ts`), its switches (`ruledSwitches.ts`)
 * and accessors (`worldFamilySettings.ts`), the session's writers (`api/ruleApi.ts`) and the
 * options the engine's context is resolved from (`session/engine.ts`) are all made from this
 * list: a new family is one row here, and its documented types.
 */
export const SETTING_FAMILIES = {
  raster: { rules: RASTER_RULES, group: 'viewDistance', named: true },
  streaming: { rules: STREAMING_RULES, group: 'viewDistance' },
  worldStreaming: { rules: WORLD_STREAMING_RULES, group: 'viewDistance', world: 'scene' },
  cut: { rules: CUT_RULES, group: 'viewDistance', world: 'scene' },
  dynamicResolution: { rules: DYNAMIC_RESOLUTION_RULES, group: 'viewDistance', world: 'scene' },
  animation: { rules: ANIMATION_RULES, group: 'viewDistance', world: 'scene' },
  foliage: { rules: FOLIAGE_RULES, group: 'foliage', world: 'scene' },
  marks: { rules: MARKS_RULES, group: 'effects', world: 'scene' },
  vehicleSounds: { rules: VEHICLE_SOUNDS_RULES, group: 'effects', world: 'scene' },
  wind: { rules: WIND_RULES, group: 'effects', world: 'scene' },
  loadingDisplay: { rules: LOADING_RULES, group: 'effects', world: 'scene' },
  shading: { rules: SHADING_RULES, group: 'viewDistance', world: 'image' },
  exposure: {
    rules: EXPOSURE_RULES,
    group: 'viewDistance',
    member: 'exposureSettings',
    world: 'image',
  },
  temporal: { rules: TEMPORAL_RULES, group: 'edgeSmoothing', world: 'image' },
  hiz: { rules: HIZ_RULES, group: 'viewDistance', world: 'image' },
  lightPattern: { rules: LIGHT_PATTERN_RULES, group: 'viewDistance', world: 'image' },
  lightProfile: { rules: LIGHT_PROFILE_RULES, group: 'shadows', world: 'image' },
  lightShape: { rules: LIGHT_SHAPE_RULES, group: 'shadows', world: 'image' },
  rectLightAtlas: { rules: RECT_LIGHT_ATLAS_RULES, group: 'shadows', world: 'image' },
  simpleLight: { rules: SIMPLE_LIGHT_RULES, group: 'shadows', world: 'image' },
  bakedLightVolume: { rules: BAKED_LIGHT_VOLUME_RULES, group: 'viewDistance', world: 'image' },
  worldField: {
    rules: WORLD_FIELD_RULES,
    group: 'viewDistance',
    world: 'image',
  },
  fieldSkyOcclusion: {
    rules: FIELD_SKY_OCCLUSION_RULES,
    group: 'viewDistance',
    world: 'image',
  },
  shadows: { rules: SHADOW_RULES, group: 'shadows', world: 'image' },
  sampledLights: { rules: SAMPLED_LIGHTS_RULES, group: 'shadows', world: 'image' },
  pathTracing: { rules: PATH_TRACING_RULES, group: 'indirectLight', world: 'image' },
  indirectLight: { rules: VIEW_PROBE_RULES, group: 'indirectLight', world: 'image' },
  reflections: { rules: REFLECTION_RULES, group: 'indirectLight', world: 'image' },
  screenSpaceTracing: { rules: SCREEN_SPACE_TRACING_RULES, group: 'indirectLight', world: 'image' },
  lightDataPacking: { rules: LIGHT_DATA_PACKING_RULES, group: 'indirectLight', world: 'image' },
  rayTracing: { rules: RAY_TRACING_RULES, group: 'indirectLight', world: 'image' },
  closures: { rules: CLOSURE_RULES, group: 'effects', world: 'image' },
  meshFieldTrace: {
    rules: MESH_FIELD_TRACE_RULES,
    group: 'indirectLight',
    world: 'image',
  },
  surfaceAtlas: { rules: SURFACE_ATLAS_RULES, group: 'indirectLight', world: 'image' },
  volumetricFog: { rules: VOLUMETRIC_FOG_RULES, group: 'shadows', world: 'image' },
  subsurfaceScattering: { rules: SUBSURFACE_SCATTERING_RULES, group: 'effects', world: 'image' },
  translucentLightVolume: {
    rules: TRANSLUCENT_LIGHT_VOLUME_RULES,
    group: 'effects',
    world: 'image',
  },
  orderIndependentTranslucency: {
    rules: ORDER_INDEPENDENT_TRANSLUCENCY_RULES,
    group: 'effects',
    world: 'image',
  },
  separateTranslucency: { rules: SEPARATE_TRANSLUCENCY_RULES, group: 'effects', world: 'image' },
  translucentBounce: { rules: TRANSLUCENT_BOUNCE_RULES, group: 'indirectLight', world: 'image' },
  thinWater: { rules: THIN_WATER_RULES, group: 'effects', world: 'image' },
  hairStrands: { rules: HAIR_STRANDS_RULES, group: 'effects', world: 'image' },
  markedDepth: { rules: MARKED_DEPTH_RULES, group: 'effects', world: 'image' },
  postProcessMaterial: { rules: POST_PROCESS_MATERIAL_RULES, group: 'effects', world: 'image' },
  densityVolumeRendering: {
    rules: DENSITY_VOLUME_RULES,
    group: 'effects',
    world: 'image',
  },
  tessellation: { rules: TESSELLATION_RULES, group: 'viewDistance', world: 'image' },
  textureFiltering: { rules: TEXTURE_FILTERING_RULES, group: 'textures', world: 'image' },
  motionBlur: { rules: MOTION_BLUR_RULES, group: 'imageEffects', world: 'image' },
  depthOfField: { rules: DEPTH_OF_FIELD_RULES, group: 'imageEffects', world: 'image' },
  bloom: { rules: BLOOM_RULES, group: 'imageEffects', world: 'image' },
  gaussianBlur: { rules: GAUSSIAN_BLUR_RULES, group: 'imageEffects', world: 'image' },
  film: { rules: FILM_RULES, group: 'imageEffects', world: 'image' },
  colorGrading: { rules: COLOR_GRADING_RULES, group: 'imageEffects', world: 'image' },
  ambientOcclusion: { rules: AMBIENT_OCCLUSION_RULES, group: 'imageEffects', world: 'image' },
  ambientCubemap: { rules: AMBIENT_CUBEMAP_RULES, group: 'indirectLight', world: 'image' },
  cubeCapture: { rules: CUBE_CAPTURE_RULES, group: 'indirectLight', world: 'image' },
  skyQuality: {
    rules: SKY_QUALITY_RULES,
    group: null,
    groups: SKY_QUALITY_RULES_BY_GROUP,
    world: 'image',
  },
} as const satisfies FamilyTable

/** A family of `SETTING_FAMILIES`. */
export type FamilyName = keyof typeof SETTING_FAMILIES
/** The settings of the family `N`, resolved: every field its value. */
export type FamilyValues<N extends FamilyName> = SettingValues<
  (typeof SETTING_FAMILIES)[N]['rules']
>

/** The settings of every family, resolved, by field: what the engine's context holds of them. */
export type AllFamilyValues = UnionToIntersection<
  { [N in FamilyName]: FamilyValues<N> }[FamilyName]
>

/** Where a setting of the world's registry stands: the family it belongs to, and the quality
 *  group whose levels write it. */
export interface SettingPlace {
  /** The family of `SETTING_FAMILIES` it belongs to. */
  readonly family: FamilyName
  /** The quality group whose levels write it. */
  readonly group: QualityGroup
}

/** The registry's settings declared outside the families (`WORLD_SETTINGS`,
 *  `session/world/settings.ts`), each with its place: the geometric error the cut reads, the
 *  temporal anti-aliasing's level, the bounced light. The one source of their groups. */
export const WORLD_SETTING_PLACES = {
  pixelError: { family: 'cut', group: 'viewDistance' },
  antialiasing: { family: 'temporal', group: 'edgeSmoothing' },
  bounce: { family: 'indirectLight', group: 'indirectLight' },
} as const satisfies Readonly<Record<string, SettingPlace>>

/** The family the registry's setting `name` belongs to: the family whose rules hold it, else the
 *  one `WORLD_SETTING_PLACES` gives it; none for a name the registry does not hold. */
export function familyOfSetting(name: string): FamilyName | undefined {
  for (const [family, { rules }] of Object.entries(SETTING_FAMILIES))
    if (Object.hasOwn(rules, name)) return family as FamilyName
  return Object.hasOwn(WORLD_SETTING_PLACES, name)
    ? WORLD_SETTING_PLACES[name as keyof typeof WORLD_SETTING_PLACES].family
    : undefined
}

/** The name of the family `name`'s accessor on the world. */
export const memberOf = (name: string, table: FamilyTable = SETTING_FAMILIES) =>
  table[name].member ?? name
/** The name of the session's writer of the family `name`: `setCut` for `cut`. */
export const setterOf = (name: string) => `set${name.charAt(0).toUpperCase()}${name.slice(1)}`
