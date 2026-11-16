import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { PAGED_SHADOW_LEVEL0_TEXELS, PAGED_SHADOW_UNIT_PER_CM } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { BIAS_FACTOR_MAX } from '../../../../lighting/shadows/classic/classicView.ts'
import { DEFAULT_SHADOW_BIAS } from '../../../../../../sdk-core/src/scene/light/fields.ts'
import type { DrawBias } from '../../../../lighting/shadows/classic/atlas/atlasPlan.ts'
import type { Written } from '../../../../frame/frameRecord.ts'

/**
 * THE DEPTH BIAS A CLASSIC MAP'S CASTERS ARE DRAWN WITH (`atlasRasterWgsl.ts` applies it per vertex): a sun's cascade and a spot light's map take a constant bias grown by the slope of
 * the surface; a point light's cube takes none at the draw (its receivers carry the bias, `classicTraceWgsl.ts`). Distances are in the engine's units. The slope factor of a cascade is
 * left out while the cascades are cached (`shadowCsmCaching`): a cached depth must not depend on the normals it was drawn with.
 */

/** The settings the biases are made from. */
export interface DrawBiasSettings {
  readonly shadowCsmDepthBias: number
  readonly shadowCsmSlopeScaleDepthBias: number
  readonly shadowMaxCsmResolution: number
  readonly shadowCsmCaching: boolean
  readonly shadowSpotLightDepthBias: number
  readonly shadowSpotLightSlopeScaleDepthBias: number
  readonly shadowMaxSlopeScaleDepthBias: number
}

/** A light's own factors on the constant bias and on the slope bias (`SceneLight.shadowBias`, `shadowSlopeBias`), held to the range the shader's word holds. */
export interface UserBias {
  readonly bias?: number
  readonly slope?: number
}
const factor = (x = DEFAULT_SHADOW_BIAS) => clamp(x, 0, BIAS_FACTOR_MAX)

/** The factors of a light that names none, the default each: what a bias is drawn with where no light's own factors are handed. Read as
 *  a record, never through `user?.`: a factor read so would be the factor or nothing, a double the optimiser boxes to join the two. */
export const NO_USER_BIAS: Required<UserBias> = {
  bias: DEFAULT_SHADOW_BIAS,
  slope: DEFAULT_SHADOW_BIAS,
}

/** The bias of a cascade bounded by a sphere of `radius` (units): the constant is the setting's times a texel of the sphere at the cascade's `resolution` (the setting's unless the atlas holds it down, `cascadeResolutionIn`). */
export function cascadeDrawBias(
  radius: number,
  s: DrawBiasSettings,
  user: UserBias = NO_USER_BIAS,
  resolution = s.shadowMaxCsmResolution,
  into: Written<DrawBias> = { constant: 0, slope: 0, maxSlope: 0 },
): DrawBias {
  into.constant = s.shadowCsmDepthBias * (radius / resolution) * factor(user.bias)
  into.slope = s.shadowCsmCaching ? 0 : s.shadowCsmSlopeScaleDepthBias * factor(user.slope)
  into.maxSlope = s.shadowMaxSlopeScaleDepthBias
  return into
}

/** The bias of a spot light's map drawn at `mip` of its map (`PAGED_SHADOW_LEVEL0_TEXELS >> mip` texels a side). */
export function spotDrawBias(
  mip: number,
  s: DrawBiasSettings,
  user: UserBias = NO_USER_BIAS,
  into: Written<DrawBias> = { constant: 0, slope: 0, maxSlope: 0 },
): DrawBias {
  into.constant =
    ((s.shadowSpotLightDepthBias * 512) / (PAGED_SHADOW_LEVEL0_TEXELS >> mip)) *
    PAGED_SHADOW_UNIT_PER_CM *
    2 *
    factor(user.bias)
  into.slope = s.shadowSpotLightSlopeScaleDepthBias * factor(user.slope)
  into.maxSlope = s.shadowMaxSlopeScaleDepthBias
  return into
}
