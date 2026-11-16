import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import { shadowOfLight } from '../../../../../../sdk-core/src/scene/light/lightShadow.ts'
import { PAGED_SHADOW_CM_PER_UNIT } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import type { Written } from '../../../../frame/frameRecord.ts'
import {
  cascadeCount,
  createViewCascades,
  type SunCascadeSettings,
} from '../../../../lighting/shadows/classic/cascadeSplits.ts'
import { viewCascadesOf } from '../../../../lighting/shadows/classic/classicView.ts'

/**
 * A SUN'S CLASSIC CASCADE SETTINGS (`shadowVirtualEnable` off), as its light names them, and the maps they take past its clipmap's
 * levels: what the dense entries (`pagedShadowDense.ts`), the cascade caches, the distance-field cascade and the plan's lights read of a sun.
 */

/** Cascade settings to write a sun's into (`sunCascadesOf`). */
export const createSunCascades = (): Written<SunCascadeSettings> => ({
  cascades: 0,
  exponent: 0,
  transitionFraction: 0,
  distance: 0,
  fadeoutFraction: 0,
  fieldDistance: 0,
})

/** A sun's cascade settings: its own near levels (`shadowOfLight`, each its default where the
 *  record names none), its distance in centimetres, the share it fades out over and its distance-field cascade's end,
 *  written into `into`. */
export function sunCascadesOf(
  light: SceneLight,
  into: Written<SunCascadeSettings> = createSunCascades(),
): SunCascadeSettings {
  const own = shadowOfLight(light)
  into.cascades = own.shadowCascades
  into.exponent = own.shadowCascadeExponent
  into.transitionFraction = own.shadowCascadeTransition
  into.distance = own.shadowDistance * PAGED_SHADOW_CM_PER_UNIT
  into.fadeoutFraction = own.shadowDistanceFadeoutFraction
  into.fieldDistance = own.fieldShadowCascade
    ? own.fieldShadowDistance * PAGED_SHADOW_CM_PER_UNIT
    : 0
  return into
}

/** The cascade settings and the view `cascadeMapCount` counts with, written at each call. */
const countedSun = createSunCascades()
const countedView = createViewCascades()

/** The maps a classic sun's entry holds past its clipmap's levels: one for each cascade its light and the view give it (`pagedShadowClipmapCascadeMap`); none in a virtual frame or an
 *  orthographic view, which draws no cascade. Counted into held records, with nothing made. */
export const cascadeMapCount = (light: SceneLight, shadows: ShadowValues, perspective: boolean) =>
  shadows.shadowVirtualEnable || !perspective
    ? 0
    : cascadeCount(sunCascadesOf(light, countedSun), viewCascadesOf(shadows, countedView))
