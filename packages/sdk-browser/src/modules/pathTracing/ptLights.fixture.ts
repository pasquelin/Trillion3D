// The path tracer's lights run from the shipped text (`lightsWgsl.test.ts`, `rectDoors.test.ts`,
// `volumeLightWgsl.test.ts`): a light's record as the shader reads it, under a sky that brings
// nothing.
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { PT_LIGHTS_WGSL } from './lightsWgsl.ts'
import type { Vec3 } from '../../../../math/src/vector/vectorTuple.ts'

/** What a sample of a light brings. */
export interface LightSample {
  radianceOverPdf: Vec3
  pdf: number
  direction: Vec3
  distance: number
}

/** What a ray that meets a light sees. */
export interface LightHit {
  radiance: Vec3
  pdf: number
  hitT: number
}

/** A sky that brings nothing, as the lights' text reads one where only lights are run. */
export const DARK_SKY = {
  ptSkyEval: () => [0, 0, 0, 0],
  ptSkySample: () => ({ radiance: [0, 0, 0], pdf: 0, direction: [0, 0, 1] }),
  ptSkyEstimate: () => 0,
}

/** A light's record as the shader reads it: place and kind, axis, colour and range, tangent and
 *  radius, sizes, shares, indirect factor. */
export const lightRecord = (
  kind: number,
  position: Vec3,
  axis: Vec3,
  colour: Vec3,
  {
    range = 0,
    tangent = [0, 0, 0] as Vec3,
    radius = 0,
    size = [0, 0, 0, 0],
    exponent = 0,
    extra = [1, 0, 0, 0],
  } = {},
) => ({
  position: [...position, kind],
  axis: [...axis, 0],
  colour: [...colour, range],
  tangent: [...tangent, radius],
  size,
  shares: [1, 1, exponent, 1],
  extra,
})

/** The lights' program run over the records `lights`. */
export const lightsOf = (lights: ReturnType<typeof lightRecord>[]) =>
  shaderRun<{
    ptSampleLight: (id: number, e: number[], point: Vec3, normal: Vec3) => LightSample
    ptTraceLight: (o: Vec3, d: Vec3, tMin: number, tMax: number, id: number) => LightHit
    ptEstimateLight: (id: number, point: Vec3, normal: Vec3) => number
  }>(PT_LIGHTS_WGSL, ['ptSampleLight', 'ptTraceLight', 'ptEstimateLight'], {
    directLights: { lights },
    ...DARK_SKY,
  })
