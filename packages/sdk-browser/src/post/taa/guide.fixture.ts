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
 *  space (`guideErrorWgsl`), as its literals hold it, in 16 bits as in 32: a code's distance `s`,
 *  `s(2√m + s)`, for the ten-bit channels, at most `2^-10` of the value for a half float,
 *  `m·2^-10(2 + 2^-10)`. */
export const guideErrorOf = (format: GuideFormat, m: number) => {
  const step = Math.fround(codeStepOf(format)),
    relative = quantizationError(format)
  return format === 'rgb10a2unorm'
    ? step * (2 * Math.sqrt(m) + step)
    : Math.fround(relative * (2 + relative)) * m
}

/** A level a channel (`levels`) and a ramp of a twentieth of a step a texel across and a thirtieth down: every fraction of a
 *  step over the tile, at the step `format`'s grid has there. */
export const rampOf = (format: GuideFormat, levels: readonly number[]) => (x: number, y: number) =>
  levels.map((level, c) => level + (0.047 * x + 0.031 * y + 0.3 * c) * gridStepAt(format, level))

/** Of the two grid points of `format` around `v`, the farther: the history as far from the input as its store may hold it
 *  (`keptGuide`). */
export const fartherOf = (format: GuideFormat) => (v: number) => {
  const step = gridStepAt(format, v)
  const below = Math.floor(v / step) * step
  return v - below >= below + step - v ? below : below + step
}
