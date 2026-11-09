import { LIGHT_SHADOW_RULES, type LightShadowField } from '../contracts/lightShadowOptions.ts'
import { ruleProperties } from './settingProperties.ts'

/** What each shadow setting of a directional light means (`../contracts/lightShadowOptions.ts`). */
const LIGHT_SHADOW_MEANINGS: Readonly<Record<LightShadowField, string>> = {
  shadowDistance:
    "Directional only: how far from the eye, in meters, its shadows are asked to reach, times the view's shadowDistanceScale: a classic shadow (shadowVirtualEnable off) draws its cascades that far, 0 none. It also lays the edge where its distance-field cascade begins.",
  shadowCascades:
    "Directional only: how many near levels its shadows are cut into: the cascades a classic shadow (shadowVirtualEnable off) draws, at most the view's shadowCsmMaxCascades, and the levels of the far-shadow test's edge, at most its shadowNearLevels.",
  shadowCascadeExponent:
    'Directional only: how many times the span of the level before each near level takes, from 1: 1 splits the distance evenly, more puts the cascades nearer the eye.',
  shadowCascadeTransition:
    "Directional only: the share of its span a near level overlaps into the next, 0 to 1: a classic cascade fades into the next over it, times the view's shadowCsmTransitionScale.",
  distanceFieldShadows:
    "Directional only: whether the cascade of the distance fields follows its near levels, where the scene's meshes have distance fields and the view's shadowFarField is on: it extends the edge of the far-shadow test, from the near levels' end to distanceFieldShadowDistance. The shadow maps take every cluster caster, so no shadow is traced against the fields on the view.",
  distanceFieldShadowDistance:
    "Directional only: where the distance-field cascade ends, in meters, scaled by the view's distanceFieldDistanceScale; by default past the light's shadow distance.",
  distanceFieldShadowTraceDistance:
    'Directional only: how far, in meters above 0, a ray of its distance-field cascade goes toward the light, 100 by default: a mesh farther than that along the ray casts no shadow on the pixel.',
  distanceFieldShadowRayStartOffsetDepthScale:
    "Directional only: the share of a pixel's distance from the camera that its distance-field ray starts off the surface by, 0.003 by default, over a fixed 2 centimeters: raise it where far surfaces shadow themselves.",
  shadowDistanceFadeoutFraction:
    'Directional only: the share, 0 to 1, of the distance its classic shadow (shadowVirtualEnable off) reaches over the end of which that shadow fades out to the light unshadowed, 0.1 by default: 0 cuts it at its end.',
}

/** The light tool's parameter of each shadow setting of a directional light, from its rule: its
 *  kind, default, bounds and what it means. */
export const lightShadowProperties = () => ruleProperties(LIGHT_SHADOW_RULES, LIGHT_SHADOW_MEANINGS)
