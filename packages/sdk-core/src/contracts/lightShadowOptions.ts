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
    shadowDistance: distance('shadowDistance', 400),
    shadowCascades: count('shadowCascades', 4, 0),
    shadowCascadeExponent: {
      ...number('shadowCascadeExponent', 3, atLeast(1)),
      takes: 'a finite number of at least 1',
    },
    shadowCascadeTransition: number('shadowCascadeTransition', 0.1, [0, 1]),
    distanceFieldShadows: flag('distanceFieldShadows', true),
    distanceFieldShadowDistance: distance('distanceFieldShadowDistance', 512),
    distanceFieldShadowTraceDistance: positive(
      'distanceFieldShadowTraceDistance',
      100,
      'a finite number of metres above 0',
    ),
    distanceFieldShadowRayStartOffsetDepthScale: nonNegative(
      'distanceFieldShadowRayStartOffsetDepthScale',
      0.003,
    ),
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
