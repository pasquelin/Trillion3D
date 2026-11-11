import { LIGHT_SHADOW_RULES, type LightShadowOptions } from '../../contracts/lightShadowOptions.ts'
import { ruledLightSettings } from './lightNumbers.ts'

/** What a page may pass to a light about its shadows (`SceneLight` shadow fields, one for each rule
 *  of `LIGHT_SHADOW_RULES`); a directional light's alone. A distance is metres, `true` its default,
 *  `false` none. */
export type LightShadowParameters = LightShadowOptions

declare module './light.ts' {
  interface Light {
    /** Directional only: how far from the eye, in metres, its shadow maps are asked to reach, scaled
     *  by the view's `shadowDistanceScale`: a classic shadow (`shadowVirtualEnable` off) draws its
     *  cascades that far. The edge of its near levels lies a little farther (427.0 at the
     *  defaults), where the distance-field cascade begins. A write reaches the world at once, and
     *  makes the light's shadows again. @defaultValue 400 @unit metres */
    shadowDistance: number
    /** Directional only: the near levels its shadows are cut into, at most the view's
     *  `shadowNearLevels`, a classic shadow's cascades at most `shadowCsmMaxCascades`.
     *  @defaultValue 4 */
    shadowCascades: number
    /** Directional only: how many times the span of the one before each near level takes, from
     *  1. @defaultValue 3 */
    shadowCascadeExponent: number
    /** Directional only: the share of its span a near level overlaps into the next, a classic
     *  cascade's fade into the next, 0 to 1. @defaultValue 0.1 */
    shadowCascadeTransition: number
    /** Directional only: whether the cascade of the distance fields follows its near levels, where
     *  the scene has distance fields. @defaultValue true */
    distanceFieldShadows: boolean
    /** Directional only: where that cascade ends, in metres, scaled by the view's
     *  `distanceFieldDistanceScale`. @defaultValue 512 @unit metres */
    distanceFieldShadowDistance: number
    /** Directional only: how far, in metres, a ray of that cascade goes toward the light.
     *  @defaultValue 100 @unit metres */
    distanceFieldShadowTraceDistance: number
    /** Directional only: the share of a pixel's depth a ray of that cascade starts off the
     *  surface by, over a fixed 2 cm. @defaultValue 0.003 */
    distanceFieldShadowRayStartOffsetDepthScale: number
    /** Directional only: the share, 0 to 1, of the distance its classic shadow (`shadowVirtualEnable` off) reaches — its
     *  cascades', or its distance-field cascade's where it draws one — over the end of which that shadow fades out to the light
     *  unshadowed; 0 cuts it at its end. @defaultValue 0.1 */
    shadowDistanceFadeoutFraction: number
  }
}

export const { take, copy, settingsSet, fromRecord, define } =
  ruledLightSettings<LightShadowParameters>(
    LIGHT_SHADOW_RULES,
    (light) => light.kind === 'directional',
  )
