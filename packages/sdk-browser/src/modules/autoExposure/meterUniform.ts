import {
  EXPOSURE_MIDDLE_GREY,
  exposureSaturationLuminance,
  type ExposureValues,
} from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import { putVec4 } from '../../gpu/core/fieldLayout.ts'
import { halfOf } from '../../post/filters/levelSizes.ts'
import { METER_PARAMS } from '../../post/exposure/meterLayout.ts'
import {
  localExposureOn,
  luminanceReading,
  reachOf,
  writeLuminanceReading,
} from '../../post/exposure/meterParams.ts'

/** Seconds of the frame the exponential's multiplier is matched to the linear run at: the
 *  multiplier makes both move as fast where they meet. */
const MATCHED_FRAME = 1 / 60

const AT = METER_PARAMS.at

/**
 * The multiplier that makes the exponential approach move as fast, where the linear run gives way
 * to it at `distance` stops, as the linear run at `speed` stops a second: at that distance both
 * cover `speed · dt` in a frame of `MATCHED_FRAME`. A speed of 0 holds the exposure: its multiplier
 * is 0, where the quotient would divide by zero.
 */
function exponentialMultiplier(speed: number, distance: number) {
  if (speed <= 0) return 0
  const startTime = distance / Math.max(speed, 0.001)
  return MATCHED_FRAME / ((1 - 2 ** (-MATCHED_FRAME * speed)) * startTime)
}

/** What the meter's uniform is written from, for one image: the settings, the `size` of the image
 *  measured in pixels, `seconds` of the world's time since the last update, whether the exposure
 *  `jumps` to what the mean asks — a first update or a view cut —, the `preExposure` the image holds
 *  its light multiplied by, which the measure divides out, and whether a metering mask weighs the
 *  pixels (`masked`). */
export type MeterUniform = {
  settings: ExposureValues
  size: readonly number[]
  seconds: number
  jumps: boolean
  preExposure: number
  masked: boolean
  /** Whether a local exposure contrast curve is set (`localExposureOn`); none by default. */
  curved?: boolean
}

/**
 * Writes the meter's uniform (`METER_PARAMS`) into `words`, `ints` its view as unsigned words,
 * from `uniform`: the pixels measured, the settings' derived terms, the seconds since the last
 * update, and the jump — also taken where the range is no range. The mean's range is held in
 * luminance (the saturation luminance times `2^EV100`), the histogram's logarithms in stops, the
 * lowest at least one under the highest.
 */
export function writeMeterParams(words: Float32Array, ints: Uint32Array, uniform: MeterUniform) {
  const { settings, size, seconds, jumps, preExposure, masked, curved } = uniform
  const reading = luminanceReading(settings)
  const saturation = exposureSaturationLuminance(settings.exposureLensAttenuation)
  const high = settings.exposureHighPercent / 100
  const low = Math.min(settings.exposureLowPercent / 100, high)
  const lowest =
    saturation * 2 ** Math.min(settings.exposureMinBrightness, settings.exposureMaxBrightness)
  const highest = saturation * 2 ** settings.exposureMaxBrightness
  const validRange = settings.exposureMinBrightness < settings.exposureMaxBrightness
  const distance = settings.exposureTransitionDistance
  ints[AT.size] = size[0]
  ints[AT.size + 1] = size[1]
  ints[AT.size + 2] = halfOf(size[0])
  ints[AT.size + 3] = halfOf(size[1])
  writeLuminanceReading(words, AT.weights, AT.histogram, reading)
  words[AT.histogram + 2] = settings.exposureBlackBucketWeight
  words[AT.bounds] = lowest * EXPOSURE_MIDDLE_GREY
  words[AT.bounds + 1] = highest * EXPOSURE_MIDDLE_GREY
  words[AT.bounds + 2] = low
  words[AT.bounds + 3] = high
  words[AT.speeds] = settings.exposureSpeedUp
  words[AT.speeds + 1] = settings.exposureSpeedDown
  words[AT.speeds + 2] = distance
  words[AT.speeds + 3] = seconds
  words[AT.response] = exponentialMultiplier(settings.exposureSpeedUp, distance)
  words[AT.response + 1] = exponentialMultiplier(settings.exposureSpeedDown, distance)
  words[AT.response + 2] = 2 ** settings.exposureBias
  words[AT.response + 3] = jumps || !validRange ? 1 : 0
  putVec4(
    words,
    AT.image,
    1 / preExposure,
    saturation,
    settings.exposureMethod === 'basic' ? 1 : 0,
    masked ? 1 : 0,
  )
  words[AT.local] = Math.log2(EXPOSURE_MIDDLE_GREY) + settings.localExposureMiddleGreyBias
  words[AT.local + 1] = settings.localExposureHighlightContrast
  words[AT.local + 2] = settings.localExposureShadowContrast
  words[AT.local + 3] = localExposureOn(settings, curved) ? 1 : 0
  words[AT.edges] = settings.localExposureHighlightThreshold
  words[AT.edges + 1] = settings.localExposureShadowThreshold
  words[AT.edges + 2] = reachOf(settings.localExposureHighlightThresholdStrength)
  words[AT.edges + 3] = reachOf(settings.localExposureShadowThresholdStrength)
}
