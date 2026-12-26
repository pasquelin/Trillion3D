import { IDENTITY_MATRIX4 } from '../../../../../math/src/matrix/matrix4.ts'

/** What an image with all of it can read: its screen, history, field and vectors. */
export const IMAGE_READS = {
  frame: 1,
  cast: 1,
  sequence: 1,
  history: true,
  screen: true,
  cache: true,
  velocity: true,
  previousInverse: Array.from(IDENTITY_MATRIX4),
  relativeThickness: 0.02,
  depthThicknessScale: 1,
  historyThickness: 0.005,
  fullResDepth: true,
  skylightLeak: [0, 0, 0] as const,
  roughSpecularFoliage: 0.8,
  posesMoving: false,
  eye: [0, 0, 0],
  exactLight: false,
}
