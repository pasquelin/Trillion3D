// The formats the shading history the rejection keeps is stored in (`guideWgsl.ts`), the steps of
// their grids and the error the rejection widens by, which the tests of its store and of the
// rejection measure against.
import { codeStepOf, quantizationError } from './colorSpaceWgsl.ts'

/** The guide's formats: ten-bit normalised channels, and half floats where the device stores no
 *  packed format (`HistoryFormats.guide`). */
export const GUIDE_FORMATS = ['rgb10a2unorm', 'rgba16float'] as const
export type GuideFormat = (typeof GUIDE_FORMATS)[number]

/** The step of `format`'s grid at `v`: a normalised channel's codes are evenly spaced
 *  (`codeStepOf`), a half float's step is its power of two below `v` over 2^10. */
export const gridStepAt = (format: GuideFormat, v: number) =>
  format === 'rgb10a2unorm' ? codeStepOf(format) : 2 ** (Math.floor(Math.log2(v)) - 10)

/** The error the rejection widens its clamp by for a history of `format` at `m` in the measurement
 *  space (`guideErrorWgsl`), as its literals hold it: a code's distance `s`, `s(2√m + s)`, for the
 *  ten-bit channels, at most `2^-10` of the value for a half float, `m·2^-10(2 + 2^-10)`; in the
 *  16-bit program (`half`), also its own rounding, ten of `2^-11` of `m`. */
export const guideErrorOf = (format: GuideFormat, m: number, half = false) => {
  const rounding = half ? 10 * 2 ** -11 : 0
  const step = Math.fround(codeStepOf(format)),
    relative = quantizationError(format)
  return format === 'rgb10a2unorm'
    ? step * (2 * Math.sqrt(m) + step) + rounding * m
    : Math.fround(relative * (2 + relative) + rounding) * m
}
