import { BLOOM_PRESET_LEVELS, type BloomField } from '../contracts/bloomRules.ts'
import type { BLOOM_CONVOLUTION_RULES } from '../contracts/bloomConvolutionOptions.ts'
import type { BLOOM_DIRT_RULES } from '../contracts/bloomDirtOptions.ts'
import { presetSentence } from './schemaParts.ts'

/** The quality levels' sentence for `field`: what they write of it (`BLOOM_PRESET_LEVELS`). */
const written = (field: BloomField) => presetSentence(BLOOM_PRESET_LEVELS, field)

/** What each setting of how the bloom is drawn means (`../contracts/bloomRules.ts`); the glow's
 *  method, intensity, levels, convolution and dirt mask are the effect chain's (`effect.bloom`). */
export const BLOOM_MEANINGS: Readonly<Record<BloomField, string>> = /* @__PURE__ */ (() => ({
  bloomQuality: `The quality of the bloom, which fixes how many of the six Gaussian levels draw, the widest first: off draws no bloom of either method, lowest and low the three widest, medium four, high five, highest all six, the default. ${written('bloomQuality')}`,
  bloomCross:
    'A bright centre given to the Gaussian blur, from 0 (the plain blur, the default) to 1 and over (each pass keeps its centre texel and blurs nothing): above 0 both passes, a cross of light with arms along both axes; below 0 only the vertical pass, by the absolute value, a streak along the horizontal.',
  bloomScreenPercentage: `The resolution the convolution bloom runs at, in percent of the image's width, used from 10 to 100 (a value outside is clamped to it, the top also to what the device holds), 50 by default: lower is much cheaper and softer, 100 the cinematic setting. ${written('bloomScreenPercentage')}`,
  bloomApplyLocalExposure:
    'Whether the local exposure is applied to the image the bloom reads, so that what glows is what the image will show; on by default.',
  bloomCacheKernel:
    "Whether the convolution bloom keeps the transform of its kernel while the kernel, its size and the image's size hold, on by default; off, it is made again at every image.",
}))()

/** What each setting of a bloom's convolution means (`../contracts/bloomConvolutionOptions.ts`,
 *  `effect.bloom({ convolution })`). */
export const BLOOM_CONVOLUTION_MEANINGS: Readonly<
  Record<keyof typeof BLOOM_CONVOLUTION_RULES, string>
> = {
  intensity:
    "Factor, 0 or more, on the share of the image's energy the convolution moves into the glow, with scatterDispersion and the bloom's intensity: the image is dimmed by as much, so the glow moves light and adds none; 0 turns the convolution off.",
  scatterDispersion:
    "Factor, 0 or more, on the kernel's scatter, the energy it holds outside its centre, which sets with intensity and the bloom's intensity the share of the image's energy spread into the glow; 0 spreads nothing.",
  size: "The kernel's width as a share of the image's width, used from 0 to 1, a value above 1 clamped to 1: a larger kernel spreads the glow farther and costs a larger transform.",
  preFilterMin:
    'The luminance of the exposed image above which a pixel is boosted before the transform, so that a lamp or a sun throws a halo and a lit wall does not; a preFilterMax under it turns the boost off.',
  preFilterMax:
    'The most luminance the boost raises a pixel to; under preFilterMin, it turns the boost off.',
  preFilterMult:
    "Factor on a boosted pixel's luminance above preFilterMin: it becomes preFilterMult × (luminance − preFilterMin) + preFilterMin, no more than preFilterMax.",
  bufferScale:
    "The padding added around the image before the transform, a share of the image's width, 0 or more (0.133 by default, 6.7 % each side): enough lets a halo cross the image's edge without wrapping to the other side, and more costs a larger transform.",
}

/** What each setting of a bloom's dirt mask means (`../contracts/bloomDirtOptions.ts`,
 *  `effect.bloom({ dirtMask })`). */
export const BLOOM_DIRT_MEANINGS: Readonly<Record<keyof typeof BLOOM_DIRT_RULES, string>> = {
  intensity:
    "Strength of the dirt mask, 0 or more: each pixel of the glow is multiplied by 1 + mask × tint × intensity / the bloom's intensity, so the dirt shows only where light spills; 0, the default, or no picture draws no dirt and costs nothing.",
}
