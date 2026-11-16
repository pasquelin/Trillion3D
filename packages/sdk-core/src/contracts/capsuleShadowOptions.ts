import { DEG2RAD } from '../../../math/src/constants.ts'
import {
  flagSetting as flag,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  positiveSetting as positive,
  rulesOf,
  type SettingValues,
} from './settingRules.ts'

/**
 * THE VIEW'S SETTINGS OF THE CAPSULE SHADOWS: the soft shadows that spheres and capsules, fitted to a
 * skinned object's bones, cast on the scene (`packages/sdk-browser/src/lighting/shadows/capsuleShadows/`). A light
 * casts them on the pixels near the object (the direct shadows); the sky and the indirect light of the
 * place are blocked by them in the direction they come from (the indirect shadows). Only an object that
 * carries capsules and asks for them casts them (`castCapsuleDirectShadow`, `castCapsuleIndirectShadow`).
 * Run-time settings, as `./settingRules.ts` says; the quality levels write none of them.
 *
 * - `capsuleShadows` (on): the master switch; off, neither kind is cast;
 * - `capsuleDirectShadows` (on): the lights' shadows; needs `capsuleShadows`;
 * - `capsuleIndirectShadows` (on): the indirect light's and the sky's shadows; needs `capsuleShadows`;
 * - `capsuleShadowsFullResolution` (off): the shadow factors are computed at the image's resolution
 *   instead of half of it each way;
 * - `capsuleMaxDirectOcclusionDistance` (4 m): how far from a capsule a light's shadow reaches;
 * - `capsuleMaxIndirectOcclusionDistance` (2 m): how far the indirect shadow reaches;
 * - `capsuleShadowFadeAngleFromVertical` (π/3, radians, from 0 to π): the angle from straight up at
 *   which the indirect shadow starts to fade out, to hide the object's shadow on itself;
 * - `capsuleIndirectConeAngle` (π/8, radians): the angle of the light source when the indirect
 *   shadow's direction is read from the place's indirect light (no stationary sky light);
 * - `capsuleSkyAngleScale` (0.6): the factor on the angle read from the sky's unoccluded direction
 *   (stationary sky light);
 * - `capsuleMinSkyAngle` (15, degrees): the least angle read from the sky's unoccluded direction;
 * - `capsuleIndirectSelfShadowingIntensity` (0.8, from 0 to 1): how much of the indirect capsule shadow an object's own surface keeps.
 */
export const CAPSULE_SHADOW_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether objects cast capsule shadows (true, the default): soft shadows from spheres and
     *  capsules fitted to the bones of a skinned object, on the scene around it, from the lights
     *  and from the sky and indirect light. @defaultValue true */
    capsuleShadows: flag('capsuleShadows', true),
    /** Whether the lights' capsule shadows are cast (true, the default), by the objects that set
     *  castCapsuleDirectShadow. @defaultValue true */
    capsuleDirectShadows: flag('capsuleDirectShadows', true),
    /** Whether the capsule shadows of the sky and the indirect light are cast (true, the default),
     *  by the objects that set castCapsuleIndirectShadow. @defaultValue true */
    capsuleIndirectShadows: flag('capsuleIndirectShadows', true),
    /** Whether the capsule shadows are computed at the image's resolution (true) instead of half of
     *  it each way (false, the default): sharper, and four times the pixels. @defaultValue false */
    capsuleShadowsFullResolution: flag('capsuleShadowsFullResolution', false),
    /** How far from a capsule, in metres, a light's capsule shadow reaches (4 by default). Takes a
     *  finite number above 0. @defaultValue 4 */
    capsuleMaxDirectOcclusionDistance: positive('capsuleMaxDirectOcclusionDistance', 4),
    /** How far from a capsule, in metres, the indirect capsule shadow reaches (2 by default). Takes
     *  a finite number above 0. @defaultValue 2 */
    capsuleMaxIndirectOcclusionDistance: positive('capsuleMaxIndirectOcclusionDistance', 2),
    /** The angle from straight up, in radians (π/3 by default), at which the indirect capsule
     *  shadow starts to fade out, so an object does not shadow itself under a light that comes from
     *  above. Takes a number from 0 to 3.141592653589793. @defaultValue 1.0471975511965976 */
    capsuleShadowFadeAngleFromVertical: number('capsuleShadowFadeAngleFromVertical', 60 * DEG2RAD, [
      0,
      Math.PI,
    ]),
    /** The angle, in radians (π/8 by default), of the light source of the indirect capsule shadow
     *  where its direction comes from the place's indirect light. Takes a finite number above 0.
     *  @defaultValue 0.39269908169872414 */
    capsuleIndirectConeAngle: positive('capsuleIndirectConeAngle', 22.5 * DEG2RAD),
    /** The factor (0.6 by default) on the angle of the indirect capsule shadow where its direction
     *  comes from the sky's unoccluded direction. Takes a finite number of at least 0.
     *  @defaultValue 0.6 */
    capsuleSkyAngleScale: nonNegative('capsuleSkyAngleScale', 0.6),
    /** The least angle, in degrees (15 by default), of the indirect capsule shadow where its
     *  direction comes from the sky's unoccluded direction. Takes a finite number above 0.
     *  @defaultValue 15 */
    capsuleMinSkyAngle: positive('capsuleMinSkyAngle', 15),
    /** How much of the indirect capsule shadow the surface of an object that casts it keeps (0.8 by
     *  default, from 0 to 1): below 1, an object shadows its own surface less than the rest of the
     *  scene. Takes a number from 0 to 1. @defaultValue 0.8 */
    capsuleIndirectSelfShadowingIntensity: number(
      'capsuleIndirectSelfShadowingIntensity',
      0.8,
      [0, 1],
    ),
  }))()

/** The field of one capsule shadow setting. */
export type CapsuleShadowField = keyof typeof CAPSULE_SHADOW_RULES
/** The capsule shadow settings, every field set. */
export type CapsuleShadowSettings = SettingValues<typeof CAPSULE_SHADOW_RULES>

/** Whether the lights' capsule shadows are cast. */
export const capsuleDirectOn = (
  settings: Pick<CapsuleShadowSettings, 'capsuleShadows' | 'capsuleDirectShadows'>,
) => settings.capsuleShadows && settings.capsuleDirectShadows

/** Whether the indirect capsule shadows are cast. */
export const capsuleIndirectOn = (
  settings: Pick<CapsuleShadowSettings, 'capsuleShadows' | 'capsuleIndirectShadows'>,
) => settings.capsuleShadows && settings.capsuleIndirectShadows

/**
 * THE CAPSULE SHADOW SETTINGS OF AN OBJECT: whether a skinned object casts them, and the shapes it casts them with.
 *
 * - `castCapsuleDirectShadow` (off): the object's capsules shade the scene from the lights; the object needs to cast a dynamic shadow;
 * - `castCapsuleIndirectShadow` (off): the object's capsules shade the sky and the indirect light;
 * - `capsuleIndirectShadowMinVisibility` (0.1, from 0 to 1): the share of the indirect light that stays under the object's shadow, however
 *   dark it would be.
 */
export const OBJECT_CAPSULE_SHADOW_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the object's `shadowCapsules` cast a soft shadow on the scene from the lights
     *  (`capsuleDirectShadows`); `false` by default. @defaultValue false */
    castCapsuleDirectShadow: flag('castCapsuleDirectShadow', false),
    /** Whether the object's `shadowCapsules` cast a soft shadow on the sky and the indirect light
     *  (`capsuleIndirectShadows`); `false` by default. @defaultValue false */
    castCapsuleIndirectShadow: flag('castCapsuleIndirectShadow', false),
    /** The share of the indirect light that stays under the object's indirect capsule shadow, from
     *  0 to 1; 0.1 by default. Takes a number from 0 to 1. @defaultValue 0.1 */
    capsuleIndirectShadowMinVisibility: number('capsuleIndirectShadowMinVisibility', 0.1, [0, 1]),
  }))()

/** One shape of an object's shadow body, fitted to a bone: a sphere, or a capsule (`length` the straight part's, along the shape's z axis turned by
 *  `rotation`, a quaternion x, y, z, w), in the space of the bone `bone`, in metres. */
export type ShadowCapsuleBody =
  | {
      readonly bone: string
      readonly kind: 'sphere'
      readonly center: readonly [number, number, number]
      readonly radius: number
    }
  | {
      readonly bone: string
      readonly kind: 'capsule'
      readonly center: readonly [number, number, number]
      readonly radius: number
      readonly length: number
      readonly rotation: readonly [number, number, number, number]
    }

const isVector = (value: unknown, length: number): value is readonly number[] =>
  Array.isArray(value) && value.length === length && value.every(Number.isFinite)

/** Whether `value` is one shape of a shadow body: a sphere or a capsule of a bone, with a centre and a radius above 0, a capsule also a length of at least 0 and a rotation. */
function isShadowCapsuleBody(value: unknown): value is ShadowCapsuleBody {
  if (typeof value !== 'object' || value === null) return false
  const body = value as Record<string, unknown>
  if (typeof body.bone !== 'string' || !body.bone) return false
  if (!isVector(body.center, 3) || typeof body.radius !== 'number' || !(body.radius > 0))
    return false
  if (body.kind === 'sphere') return true
  return (
    body.kind === 'capsule' &&
    typeof body.length === 'number' &&
    body.length >= 0 &&
    isVector(body.rotation, 4)
  )
}

/** Whether `value` is a list of shadow body shapes. */
export const isShadowCapsules = (value: unknown): value is readonly ShadowCapsuleBody[] =>
  Array.isArray(value) && value.every(isShadowCapsuleBody)

/** What a shadow body is, in words. */
export const SHADOW_CAPSULES_EXPECTED =
  'a list of { bone, kind: sphere | capsule, center: [x, y, z], radius above 0 } and, for a capsule, a length of at least 0 and a rotation [x, y, z, w]'

/** The shadow body of an object that sets none. */
export const NO_SHADOW_CAPSULES: readonly ShadowCapsuleBody[] = /* @__PURE__ */ Object.freeze([])
