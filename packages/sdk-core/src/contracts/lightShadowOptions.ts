import { fieldsOf, refusal } from './nameMatch.ts'
import {
  atLeast,
  countSetting as count,
  distanceSetting as distance,
  flagSetting as flag,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  positiveSetting as positive,
  resolveSettings,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'

/**
 * THE SHADOWS OF A DIRECTIONAL LIGHT, the settings of the light itself, one for each rule below
 * (`LIGHT_SHADOW_RULES`, the one source of their names, kinds and defaults): its fields on the
 * light's record (`SceneLight`), its properties (`Light`), the light tool's parameters. They are a
 * directional light's alone. A light whose any of them changes is made again, its cached shadow
 * pages dropped, as the light a new `shadowDistance` makes (`lightCache.ts`). The view's settings
 * that shape the same shadows are `shadowOptions.ts`'; what they make of them, the far-shadow edge
 * and the distance-field cascade, `sunCascades.ts`. The first four lay the cascades a classic
 * shadow (`shadowVirtualEnable` off) draws the sun in (`cascadeSplits.ts`), as the reference's
 * dynamic shadow distance, cascade count, distribution exponent and transition fraction do:
 *
 * - `shadowDistance` (400 metres): how far from the eye the light's shadow maps are asked to
 *   reach; `true` is the default, `false` none;
 * - `shadowCascades` (4): the near levels it is cut into, at most the view's `shadowNearLevels`
 *   (a classic shadow's, `shadowCsmMaxCascades`); `shadowCascadeExponent` (3, from 1): how many
 *   times the span of the one before each takes; `shadowCascadeTransition` (0.1, 0 to 1): the
 *   share of its span a level overlaps into the next. No far level is drawn by either shadow, so
 *   the light has none;
 * - `distanceFieldShadows` (on): whether the distance-field cascade is made, from the near levels'
 *   end to `distanceFieldShadowDistance` (512 metres), `true` the default, `false` none;
 * - `distanceFieldShadowTraceDistance` (100 metres): how far a ray of that cascade goes toward the light;
 * - `distanceFieldShadowRayStartOffsetDepthScale` (0.003): the share of a pixel's depth its ray starts off the surface by, over a fixed 2 cm;
 * - `shadowDistanceFadeoutFraction` (0.1, 0 to 1): the share of the distance its classic shadow reaches (its cascades', or its
 *   distance-field cascade's where it draws one) over the end of which that shadow fades out to the light unshadowed, as the
 *   view's depth crosses it — the reference's fade of the whole scene's dynamic shadow to its static one, none here.
 */
export const LIGHT_SHADOW_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Directional only: how far from the eye, in meters, its shadows are asked to reach, times the
     *  view's shadowDistanceScale: a classic shadow (shadowVirtualEnable off) draws its cascades
     *  that far, 0 none. Takes a finite number of metres of at least 0, true or false.
     *  @defaultValue 400 */
    shadowDistance: distance('shadowDistance', 400),
    /** Directional only: how many near levels its shadows are cut into: the cascades a classic
     *  shadow (shadowVirtualEnable off) draws, at most the view's shadowCsmMaxCascades, and the
     *  levels of the far-shadow test's edge, at most its shadowNearLevels. Takes a whole number of
     *  at least 0. @defaultValue 4 */
    shadowCascades: count('shadowCascades', 4, 0),
    /** Directional only: how many times the span of the level before each near level takes, from 1:
     *  1 splits the distance evenly, more puts the cascades nearer the eye. Takes a finite number
     *  of at least 1. @defaultValue 3 */
    shadowCascadeExponent: {
      ...number('shadowCascadeExponent', 3, atLeast(1)),
      takes: 'a finite number of at least 1',
    },
    /** Directional only: the share of its span a near level overlaps into the next, 0 to 1: a
     *  classic cascade fades into the next over it, times the view's shadowCsmTransitionScale.
     *  Takes a number from 0 to 1. @defaultValue 0.1 */
    shadowCascadeTransition: number('shadowCascadeTransition', 0.1, [0, 1]),
    /** Directional only: whether the cascade of the distance fields follows its near levels, where
     *  the scene's meshes have distance fields and the view's shadowFarField is on: it extends the
     *  edge of the far-shadow test, from the near levels' end to distanceFieldShadowDistance.
     *  @defaultValue true */
    distanceFieldShadows: flag('distanceFieldShadows', true),
    /** Directional only: where the distance-field cascade ends, in meters, scaled by the view's
     *  distanceFieldDistanceScale; by default past the light's shadow distance. Takes a finite
     *  number of metres of at least 0, true or false. @defaultValue 512 */
    distanceFieldShadowDistance: distance('distanceFieldShadowDistance', 512),
    /** Directional only: how far, in meters above 0, a ray of its distance-field cascade goes
     *  toward the light, 100 by default: a mesh farther than that along the ray casts no shadow on
     *  the pixel. Takes a finite number of metres above 0. @defaultValue 100 */
    distanceFieldShadowTraceDistance: positive(
      'distanceFieldShadowTraceDistance',
      100,
      'a finite number of metres above 0',
    ),
    /** Directional only: the share of a pixel's distance from the camera that its distance-field
     *  ray starts off the surface by, 0.003 by default, over a fixed 2 centimeters: raise it where
     *  far surfaces shadow themselves. Takes a finite number of at least 0. @defaultValue 0.003 */
    distanceFieldShadowRayStartOffsetDepthScale: nonNegative(
      'distanceFieldShadowRayStartOffsetDepthScale',
      0.003,
    ),
    /** Directional only: the share, 0 to 1, of the distance its classic shadow (shadowVirtualEnable
     *  off) reaches over the end of which that shadow fades out to the light unshadowed, 0.1 by
     *  default: 0 cuts it at its end. Takes a number from 0 to 1. @defaultValue 0.1 */
    shadowDistanceFadeoutFraction: number('shadowDistanceFadeoutFraction', 0.1, [0, 1]),
  }))()

/** The field of one shadow setting of a light. */
export type LightShadowField = keyof typeof LIGHT_SHADOW_RULES
/** The fields of a light's shadow settings, in the rules' order. */
export const LIGHT_SHADOW_FIELDS = /* @__PURE__ */ Object.keys(
  LIGHT_SHADOW_RULES,
) as readonly LightShadowField[]
/** What a host writes for a light's shadows: any of its fields, or nothing for its default. */
export type LightShadowOptions = SettingOptions<typeof LIGHT_SHADOW_RULES>
/** A light's shadow settings, every field set. */
export type LightShadow = SettingValues<typeof LIGHT_SHADOW_RULES>
/** A shadow distance as a host writes it: metres, `true` the default, `false` none. */
export type ShadowDistanceOption = LightShadowOptions['shadowDistance']
/** The shadow distance a directional light has when it names none, in metres. */
export const SHADOW_DISTANCE_DEFAULT = /* @__PURE__ */ (() =>
  LIGHT_SHADOW_RULES.shadowDistance.default)()

/** The settings `fields` name, each as its rule takes it, the others at their defaults.
 *  @throws TypeError naming a field a light does not have, or a value a field does not take. */
export const resolveLightShadow = (fields: Readonly<Record<string, unknown>>): LightShadow =>
  resolveSettings(
    LIGHT_SHADOW_RULES,
    fieldsOf(fields, LIGHT_SHADOW_FIELDS, 'the shadows of a light', refusal('light shadow')),
  )
