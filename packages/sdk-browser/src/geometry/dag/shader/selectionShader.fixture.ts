import { dagSelectionShader } from './shader.ts'
import { OCCLUSION_TWO_PASS } from './occlusionWgsl.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'

/** The kernel of a session whose project switch is off. */
export const DAG_SELECTION_SHADER = dagSelectionShader(false)

/** A two-pass cut's view from the world's origin, identity-posed, one pixel of error over 1000. */
export const originView = (serial: number) => ({
  occlusion: OCCLUSION_TWO_PASS,
  serial,
  cameraWorld: [0, 0, 0],
  view: new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  pixelError: 1,
  pixelScale: [0, 1000],
  perspective: 1,
  near: 0.1,
})
