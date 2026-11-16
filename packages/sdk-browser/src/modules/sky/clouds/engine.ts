/**
 * The clouds' door to the families that compose their code: the path tracer's traced clouds bind
 * the material the sky's code makes and read it with the same text (`modules/pathTracing/`),
 * whether the sky's code has arrived or not, and the instruments draw the clouds' shadow maps'
 * debug view over the maps the sky's code traced (`frame/render/encodeCloudShadowDebug.ts`, the
 * `debugViews` family). Their code alone reads it, fetched with their families — files they share
 * with the sky's family, no part of its entry (`../skyCode.ts`) nor of the renderer; no frame of the
 * renderer does (`../engine.ts` is the renderer's door, `../read/engine.ts` the read side's).
 */
export {
  CLOUD_MATERIAL_WGSL,
  cloudMaterialBindings,
  cloudMaterialLayoutEntries,
} from './materialWgsl.ts'
export { CLOUD_SHADOW_DEBUG_GROUP, CLOUD_SHADOW_DEBUG_WGSL } from './shadowDebugWgsl.ts'
