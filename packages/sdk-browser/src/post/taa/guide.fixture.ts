// The formats the shading history the rejection keeps is stored in (`guideWgsl.ts`) and the steps of
// their grids, which the tests of its store and of the rejection measure against.
import { codeStepOf } from './colorSpaceWgsl.ts'

/** The guide's formats: ten-bit normalised channels, and half floats where the device stores no
 *  packed format (`HistoryFormats.guide`). */
export const GUIDE_FORMATS = ['rgb10a2unorm', 'rgba16float'] as const
export type GuideFormat = (typeof GUIDE_FORMATS)[number]

/** The step of `format`'s grid at `v`: a normalised channel's codes are evenly spaced
 *  (`codeStepOf`), a half float's step is its power of two below `v` over 2^10. */
export const gridStepAt = (format: GuideFormat, v: number) =>
  format === 'rgb10a2unorm' ? codeStepOf(format) : 2 ** (Math.floor(Math.log2(v)) - 10)
