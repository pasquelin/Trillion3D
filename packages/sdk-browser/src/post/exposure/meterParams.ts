import {
  EXPOSURE_LUMINANCE_WEIGHTS,
  exposureSaturationLuminance,
  type ExposureValues,
} from '../../../../sdk-core/src/contracts/exposureOptions.ts'

/** How near to 1 a contrast or a strength is to leave the image as it is. */
const NEARLY = 1e-8
/** The distance past a threshold, in stops, of a strength of 1: the contrast scale takes over
 *  at once, as a distance no image reaches. */
const SHARPEST = 1e30

const moved = (value: number) => Math.abs(value - 1) > NEARLY

/** Whether the settings ask the local exposure to run: its switch on (`localExposure`), and a contrast, or the detail, not 1, or a
 *  contrast curve (`curved`: a curve set, whatever it gives). At 1 for all three and with no curve the layers put every pixel back
 *  where it was; its switch off, none of its passes is drawn whatever they say. */
export const localExposureOn = (settings: ExposureValues, curved = false) =>
  settings.localExposure &&
  (curved ||
    moved(settings.localExposureHighlightContrast) ||
    moved(settings.localExposureShadowContrast) ||
    moved(settings.localExposureDetailStrength))

/** How far past a threshold the contrast takes over: `1 / (1 − strength)` stops. */
export const reachOf = (strength: number) => (strength >= 1 ? SHARPEST : 1 / (1 - strength))

/** What `luminanceReading` gives, rewritten at each call: a frame allocates none. */
const reading = {
  weights: EXPOSURE_LUMINANCE_WEIGHTS.uniform as readonly number[],
  lowest: 0,
  scale: 0,
  bias: 0,
}

/**
 * How the exposure reads a pixel's luminance and places it in its histogram, from the settings:
 * the weights of the colour channels, the lowest luminance counted, and the scale and bias taking
 * a log2 luminance into [0, 1] over the histogram, whose lowest stop is read at least one under
 * its highest. The histogram's stops are EV100s: they are moved by the saturation luminance's
 * logarithm (`exposureSaturationLuminance`). The meter (`writeMeterParams`, the automatic
 * exposure's code: `../../modules/autoExposure/meterUniform.ts`) and the local exposure, which
 * reads the same luminance, take them from here; the object is the same at each call, read before
 * the next.
 */
export function luminanceReading(settings: ExposureValues) {
  const shift = Math.log2(exposureSaturationLuminance(settings.exposureLensAttenuation))
  const logMax = settings.exposureHistogramLogMax + shift
  const logMin = Math.min(settings.exposureHistogramLogMin + shift, logMax - 1)
  reading.weights = EXPOSURE_LUMINANCE_WEIGHTS[settings.exposureLuminanceMethod]
  reading.lowest = 2 ** logMin
  reading.scale = 1 / (logMax - logMin)
  reading.bias = -logMin * reading.scale
  return reading
}

/** `reading` written into `words`: the weights and the lowest luminance at `weightsAt` (the
 *  weights' three words, then the lowest), the scale and the bias at `histogramAt`. */
export function writeLuminanceReading(
  words: Float32Array,
  weightsAt: number,
  histogramAt: number,
  reading: ReturnType<typeof luminanceReading>,
) {
  words.set(reading.weights, weightsAt)
  words[weightsAt + 3] = reading.lowest
  words[histogramAt] = reading.scale
  words[histogramAt + 1] = reading.bias
}
