import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { TAA_VIEW_WGSL } from './bindingsWgsl.ts'
import {
  codeStepOf,
  COLOR_SPACES_WGSL,
  DITHER_WGSL,
  HALF_PRECISION,
  isNormalizedFormat,
  mantissaMasksOf,
  type Precision,
  quantizationError,
  quantizationErrorsOf,
} from './colorSpaceWgsl.ts'

/**
 * THE SHADING HISTORY THE SHADING REJECTION KEEPS (the guide, `rejectionWgsl.ts`): a colour of the
 * perceptual space on the analysis grid, stored in `HistoryFormats.guide` — ten-bit normalised
 * channels, or half floats where the device stores no packed format —, and how far the value it holds
 * may lie from the one it stands for.
 *
 * `keptGuide`, the value a grid texel `g` writes for the next image: the image `input` (linear,
 * exposed) blended with the history `history` (perceptual) at the share `taken`, in the perception
 * space of offset one, then rounded stochastically onto the store's grid — a normalised channel's
 * codes, `1/(2^bits − 1)` apart (`codeStepOf`), by `ditherUnorm` for a store that rounds to the nearest
 * code; a half float's, its own power of two, by `ditherFloat` and cut toward zero to its ten bits
 * of mantissa here (`mantissaMasksOf`), so its store holds the value as it is, whatever rounding
 * the device's conversion to half floats makes.
 * Two choices make the history reach the input and stay by it:
 * - In 32 bits whatever the program's precision: the least move of the history in an image is the
 *   share (`view.rates.y`, 1/65 at half the display's side) of a step, about 2^-16 — a 16-bit blend
 *   (eleven significant bits) rounds such moves away within some eight steps of the input, and a
 *   16-bit share's complement (1 − 1/65 held as 1 − 1/64) leaks the history away from it. The
 *   history is read in 32 bits (`guideAt`) and blended as itself plus the share of the difference,
 *   the sum's the one rounding.
 * - Drawn at the texel and the image: `frameRandom` of the grid texel `g` and of the noise clock's
 *   index (`view.jitter.z`), which runs on through a burst of changes — a draw a texel met every
 *   eight images would leave gaps no share of a step crosses, where the history stops short of the
 *   input, and one of a lane's place in its workgroup is the same every 26 texels, a lattice.
 *   Unbiased at each texel over the images, the rounding moves the history a step with the
 *   probability of the blend's fraction of one: from any value it reaches the two grid points around
 *   a constant input and never leaves them (`guideError`). The index starts again at each burst and
 *   stays at zero where a session freezes its temporal sequences: a texel then rounds by one draw,
 *   and a history that comes from further than a step may stop short of the input.
 */
export const guideKeptWgsl = (format: GPUTextureFormat) =>
  wgslBlock(
    `TAA_GUIDE_KEPT_${format}`,
    [TAA_VIEW_WGSL, COLOR_SPACES_WGSL, DITHER_WGSL],
    `
fn keptGuide(input:vec3f,history:vec3f,taken:f32,g:vec2i)->vec3f{
 let held=addPerception(perceptualToLinear(history),1.0);
 let blended=linearToPerceptual(removePerception(held+(addPerception(input,1.0)-held)*taken,1.0));
 let draw=frameRandom(g,u32(view.jitter.z)).x;
 return ${
   isNormalizedFormat(format)
     ? `ditherUnorm(blended,draw,${wgslF32(codeStepOf(format))})`
     : `bitcast<vec3f>(bitcast<vec3u>(ditherFloat(blended,draw,${quantizationErrorsOf(format)}))&${mantissaMasksOf(format)})`
 };
}`,
  )

/** The 16-bit program's own rounding of what the rejection compares, relative to the value compared
 *  (`guideError`): half a half float's step, 2^-11 of the value, at each of ten roundings — the
 *  input's and the history's measures rounded once each to 16 bits, the binomial 3×3 blur of each
 *  (its weights powers of two, so its products exact: its eight additions round by at most 3.5 of
 *  them, weighed), and the box's bound widened by the clamp error. */
const HALF_COMPARISON_ROUNDING = 10 * (quantizationError('rgba16float') / 2)

/**
 * How far the history the rejection compares, in the measurement space (`m`, the perceptual value
 * squared), may lie from the value it stands for: what the shading rejection widens its clamp by
 * besides the display's step (`measureRejection`), so a history its store rounds is never taken for a
 * change of the shading.
 * - The store's step `s`. Every image the history moves between its last value and the input and is
 *   rounded onto the grid point below or above (`keptGuide`): it stands on one of the two grid points
 *   around the value it follows, less than `s` from it. The rejection holds the history and the
 *   input to each other, each held value between the two (`heldInW3`), and compares their 3×3
 *   binomial blurs: at a texel the held history `aₖ` lies within `s(2gₖ + s)` of the held input,
 *   `gₖ` the lesser of the two perceptual values, no more than `√aₖ`; over the blur `m = Σ wₖaₖ`, by
 *   at most `Σ wₖ s(2√aₖ + s) ≤ s(2√m + s)` (the weights sum to one, the root is concave): for a
 *   normalised store, `s` its codes' distance; for a half float, `s ≤ gₖ·2^-10`, so
 *   `m·2^-10(2 + 2^-10)`.
 * - In the 16-bit program, its own rounding of the comparison, `HALF_COMPARISON_ROUNDING` of `m`;
 *   none in 32 bits, whose ten roundings come to about a thousandth of the display's step.
 * A change of the shading past the display's step and this is still rejected; the share of the
 * history it keeps rises by this widening over the change.
 */
export const guideErrorWgsl = (format: GPUTextureFormat, p: Precision) => {
  const rounding = p === HALF_PRECISION ? HALF_COMPARISON_ROUNDING : 0
  const relative = quantizationError(format)
  const step = wgslF32(codeStepOf(format))
  const error = isNormalizedFormat(format)
    ? `${step}*(2.0*sqrt(m)+${step})${rounding ? `+${wgslF32(rounding)}*m` : ''}`
    : `${wgslF32(relative * (2 + relative) + rounding)}*m`
  return wgslBlock(
    `TAA_GUIDE_ERROR_${format}${p.S}`,
    [],
    `
fn guideError(m:${p.V3})->${p.V3}{return ${error};}`,
  )
}
