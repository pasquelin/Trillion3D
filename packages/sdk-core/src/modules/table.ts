import { AMBIENT_OCCLUSION_MODULE } from './ambientOcclusion/engine.ts'
import { ANIMATION_MODULE } from './animation/engine.ts'
import { AUDIO_MODULE } from './audio/engine.ts'
import { AUTO_EXPOSURE_MODULE } from './autoExposure/engine.ts'
import { BAKED_LIGHT_MODULE } from './bakedLight/engine.ts'
import { BENCHMARK_MODULE } from './benchmark/engine.ts'
import { BOUNCE_MODULE } from './bounce/engine.ts'
import { COMPILER_MODULE } from './compiler/engine.ts'
import { DECALS_MODULE } from './decals/engine.ts'
import { DEFORMATION_MODULE } from './deformation/engine.ts'
import { DISPLACEMENT_MODULE } from './displacement/engine.ts'
import { EFFECTS_MODULE } from './effects/engine.ts'
import { FOG_MODULE } from './fog/engine.ts'
import { FOLIAGE_MODULE } from './foliage/engine.ts'
import { GUIDES_MODULE } from './guides/engine.ts'
import { HAIR_MODULE } from './hair/engine.ts'
import { INSTRUMENTS_MODULE } from './instruments/engine.ts'
import { GLTF_EXPORT_MODULE } from './gltfExport/engine.ts'
import { LIGHT_FUNCTIONS_MODULE } from './lightFunctions/engine.ts'
import { LIGHT_PROFILES_MODULE } from './lightProfiles/engine.ts'
import { PARTICLES_MODULE } from './particles/engine.ts'
import { PATH_TRACING_MODULE } from './pathTracing/engine.ts'
import { PAWN_MODULE } from './pawn/engine.ts'
import { PHYSICS_MODULE } from './physics/engine.ts'
import { PLANAR_REFLECTIONS_MODULE } from './planarReflections/engine.ts'
import { RECT_LIGHT_PICTURES_MODULE } from './rectLightPictures/engine.ts'
import { REFLECTION_CAPTURES_MODULE } from './reflectionCaptures/engine.ts'
import { REFLECTIONS_MODULE } from './reflections/engine.ts'
import { SAMPLED_LIGHTS_MODULE } from './sampledLights/engine.ts'
import { SHADOWS_MODULE } from './shadows/engine.ts'
import { SKY_MODULE } from './sky/descriptor.ts'
import { SORTED_TRANSLUCENCY_MODULE } from './sortedTranslucency/engine.ts'
import { STATS_MODULE } from './stats/engine.ts'
import { SUBSURFACE_MODULE } from './subsurface/engine.ts'
import { TERRAIN_MODULE } from './terrain/engine.ts'
import { TRANSLUCENCY_VOLUME_MODULE } from './translucencyVolume/engine.ts'
import { VIRTUAL_TEXTURES_MODULE } from './virtualTextures/engine.ts'
import { VOLUMES_MODULE } from './volumes/engine.ts'
import { WATER_MODULE } from './water/engine.ts'
import { WORLD_PARTITION_MODULE } from './worldPartition/engine.ts'

/**
 * Every module of the engine, by its descriptor, in the order a world's manager registers them —
 * the order they start in when none requires another, and stop in reverse: the one list a world's
 * manager is built from (`session/world/worldModules.ts`), an editor's list of modules reads
 * (`world.modules.list()`) and the docs name (`docs/engine/modules.md`). A module is added here,
 * once its descriptor is declared in its own folder.
 */
export const ENGINE_MODULES = Object.freeze([
  SKY_MODULE,
  STATS_MODULE,
  PHYSICS_MODULE,
  TERRAIN_MODULE,
  PARTICLES_MODULE,
  AUDIO_MODULE,
  ANIMATION_MODULE,
  EFFECTS_MODULE,
  BENCHMARK_MODULE,
  GUIDES_MODULE,
  PATH_TRACING_MODULE,
  COMPILER_MODULE,
  VOLUMES_MODULE,
  DECALS_MODULE,
  SUBSURFACE_MODULE,
  SAMPLED_LIGHTS_MODULE,
  DEFORMATION_MODULE,
  WATER_MODULE,
  AMBIENT_OCCLUSION_MODULE,
  HAIR_MODULE,
  FOG_MODULE,
  TRANSLUCENCY_VOLUME_MODULE,
  REFLECTION_CAPTURES_MODULE,
  PLANAR_REFLECTIONS_MODULE,
  LIGHT_PROFILES_MODULE,
  LIGHT_FUNCTIONS_MODULE,
  AUTO_EXPOSURE_MODULE,
  RECT_LIGHT_PICTURES_MODULE,
  DISPLACEMENT_MODULE,
  VIRTUAL_TEXTURES_MODULE,
  BAKED_LIGHT_MODULE,
  FOLIAGE_MODULE,
  INSTRUMENTS_MODULE,
  GLTF_EXPORT_MODULE,
  PAWN_MODULE,
  WORLD_PARTITION_MODULE,
  SORTED_TRANSLUCENCY_MODULE,
  REFLECTIONS_MODULE,
  BOUNCE_MODULE,
  SHADOWS_MODULE,
] as const)

/** The name of a module of the engine (`ENGINE_MODULES`). */
export type EngineModuleName = (typeof ENGINE_MODULES)[number]['name']
