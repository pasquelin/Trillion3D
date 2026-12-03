import type { CastRayTracedShadow } from '../../contracts/rayTracedShadowOptions.ts'
import { LIGHT_CONTACT_SHADOW_RULES } from '../../contracts/lightContactShadowOptions.ts'
import { ruledLightSettings } from './lightNumbers.ts'

/** What a page may pass to a light about its contact shadows and its indirect lighting factor: the fields of
 *  `LIGHT_CONTACT_SHADOW_RULES`, whose rules say what each takes; every kind of light has them. */
export interface LightContactShadowParameters {
  /** The length of the contact shadow ray, in screen units unless `contactShadowLengthInWorldSpace`;
   *  0, the default, casts none. */
  contactShadowLength?: number
  /** Whether the contact shadow ray's length is in metres, off by default. */
  contactShadowLengthInWorldSpace?: boolean
  /** How dark the contact shadow is where it meets a casting surface, 0 to 1; 1 by default. */
  contactShadowCastingIntensity?: number
  /** How dark it is where it meets a surface that casts none, 0 to 1; 0 by default. */
  contactShadowNonCastingIntensity?: number
  /** The factor on the light the light gives the scene's indirect lighting, 1 by default. */
  indirectLightingIntensity?: number
  /** Whether the light's shadow is ray traced: `'disabled'`, `'useProjectSetting'` (the default)
   *  or `'enabled'`. */
  castRayTracedShadow?: CastRayTracedShadow
  /** The rays a pixel casts to this light when it is ray traced, 1 by default; at least 1. */
  rayTracedShadowSamplesPerPixel?: number
}

declare module './light.ts' {
  interface Light {
    /** See `LIGHT_CONTACT_SHADOW_RULES`: a write is checked by its rule and reaches the world at once;
     *  0, the default, casts none. @defaultValue 0 */
    contactShadowLength: number
    /** See `LIGHT_CONTACT_SHADOW_RULES`. @defaultValue false */
    contactShadowLengthInWorldSpace: boolean
    /** See `LIGHT_CONTACT_SHADOW_RULES`. @defaultValue 1 */
    contactShadowCastingIntensity: number
    /** See `LIGHT_CONTACT_SHADOW_RULES`. @defaultValue 0 */
    contactShadowNonCastingIntensity: number
    /** See `LIGHT_CONTACT_SHADOW_RULES`. @defaultValue 1 */
    indirectLightingIntensity: number
    /** See `LIGHT_CONTACT_SHADOW_RULES`. @defaultValue "useProjectSetting" */
    castRayTracedShadow: CastRayTracedShadow
    /** See `LIGHT_CONTACT_SHADOW_RULES`. @defaultValue 1 */
    rayTracedShadowSamplesPerPixel: number
  }
}

export const { take, copy, settingsSet, fromRecord, define } =
  ruledLightSettings<LightContactShadowParameters>(LIGHT_CONTACT_SHADOW_RULES)
