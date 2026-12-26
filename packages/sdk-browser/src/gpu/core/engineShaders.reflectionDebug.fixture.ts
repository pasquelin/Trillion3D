import {
  REFLECTION_DEBUG_WGSL,
  REFLECTION_FRONT_DEBUG_WGSL,
} from '../../lighting/reflections/debugViewWgsl.ts'

/** The views of the reflections' stages and histories, of the opaque surface and of the front one
 *  (`../../lighting/reflections/debugView.ts`). */
export const REFLECTION_DEBUG_SHADERS: Record<string, string> = {
  REFLECTION_DEBUG: REFLECTION_DEBUG_WGSL,
  REFLECTION_FRONT_DEBUG: REFLECTION_FRONT_DEBUG_WGSL,
}
