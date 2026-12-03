import { createSampledGeometry, writeSampledGeometry, type SampledGeometry } from './layout.ts'

/** The geometry of an image of `width` × `height` pixels downsampled by `downsample`, `samples` to a
 *  downsampled pixel, in a record of its own: a test's, the engine writing a view's in place
 *  (`writeSampledGeometry`). */
export const sampledGeometry = (
  width: number,
  height: number,
  downsample: readonly [number, number],
  samples: readonly [number, number],
): SampledGeometry =>
  writeSampledGeometry(createSampledGeometry(), width, height, downsample, samples)
