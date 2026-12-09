import { mipCount } from '../../../../math/src/scalar/integers.ts'
import type { PathTracingSettings } from './framePlan.ts'

/** The levels of the motion pyramid and the step between two levels the estimate visits. */
export const DN_MIPS = 7
export const DN_MIP_STEP = 2
/** The shifts tried at each level (a 5 by 5 window), the slices of four distances that hold them. */
export const DN_SLICES = 7
/** The scale that brings a CIE 2000 difference to the mean of the colour distance. */
export const DN_DELTA_E_SCALE = 0.0141

/** The levels of the pyramid of a view: 7 when its smaller side holds them, else fewer (the motion is not estimated). */
export const denoiseMips = (size: readonly [number, number]) =>
  Math.min(DN_MIPS, mipCount(Math.min(size[0], size[1])))

/** The blending factors of the temporal stage, written into `out`: Eta at -1 is one just-noticeable difference, Kappa at -1 makes the weight reach zero at `DeltaE`.
 *  The error distance of a CIE 2000 difference `d` is `log2(2 + d · DN_DELTA_E_SCALE)`, summed here where it is read: a call
 *  returning it, not inlined, boxed it at each image. Each factor is written into `out` in the branch that finds it: one variable
 *  joining the setting, read untyped from the settings record, and the computed quotient boxed the quotient at each image. */
export function blendingFactors(
  settings: PathTracingSettings,
  out = { kappa: 0, eta: 0, alpha: 0 },
) {
  const eta = settings.pathTracingHistoryDenoiseStep
  if (eta === -1) out.eta = Math.log2(2 + DN_DELTA_E_SCALE)
  else out.eta = eta
  const kappa = settings.pathTracingHistoryDenoiseSharpness
  if (kappa === -1) {
    const deltaE = Math.max(settings.pathTracingHistoryDenoiseColourGap, 1 + 1e-6)
    out.kappa = 1 / (Math.log2(2 + deltaE * DN_DELTA_E_SCALE) - out.eta)
  } else out.kappa = kappa
  out.alpha = settings.pathTracingHistoryDenoiseBlend
  return out
}

/** The passes of blur a level of the pyramid takes (each a horizontal and a vertical one). */
export const blurSize = (mip: number) => (mip === 0 ? 3 : mip === 2 ? 2 : 1)

/** Whether the level estimates the motion of the image against itself, to subtract it. */
export const removesSelfOffset = (settings: PathTracingSettings, mip: number) =>
  settings.pathTracingHistoryDenoiseMotionStep === 1 &&
  mip <= settings.pathTracingHistoryDenoiseSubPixelFirstLevel &&
  settings.pathTracingHistoryDenoiseSubPixelOffset

/** Whether the level fits a sub-pixel offset. */
export const usesSubPixel = (settings: PathTracingSettings, mip: number) =>
  mip <= settings.pathTracingHistoryDenoiseSubPixelFirstLevel &&
  settings.pathTracingHistoryDenoiseSubPixelOffset

/** Whether the level measures the total variation of the error. */
export const usesTotalVariation = (settings: PathTracingSettings, mip: number) =>
  settings.pathTracingHistoryDenoiseVariationWeight &&
  mip === 0 &&
  settings.pathTracingHistoryDenoiseSubPixelOffset

/** The motion source that asks for the fusion of variances rather than a texture. */
export const sourceIsFusion = (source: number) => source < 0 || source > 3

/** Whether the prepass keeps a variance map: the fusion needs it, and so does the image of the variance, written on demand (the spatial stage reads it). */
export const wantsVarianceTexture = (settings: PathTracingSettings) =>
  settings.pathTracingDenoiseKindOutputVarianceTexture || settings.pathTracingNeighbourDenoise
export const wantsVarianceMap = (settings: PathTracingSettings) =>
  sourceIsFusion(settings.pathTracingHistoryDenoiseInput) || wantsVarianceTexture(settings)
/** Whether the radiance of the last image must be kept: the motion sources that read it, the albedo or the normals of it. */
export const keepsFeatureHistory = (settings: PathTracingSettings) =>
  settings.pathTracingHistoryDenoise && [1, 2, 3].includes(settings.pathTracingHistoryDenoiseInput)
