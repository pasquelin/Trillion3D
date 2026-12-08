// What the instruments' tests share: their entries assembled on the integration's own program, a pixel instrument asked by name.
import assert from 'node:assert/strict'
import { assertProgramAssembles } from '../../../packages/sdk-browser/src/gpu/core/wgslNames.fixture.ts'
import { integrateShader } from '../../../packages/sdk-browser/src/modules/bounce/kit.fixture.ts'
import { readInstrument } from './vanPoseReport.ts'

/** The integration's programs an instrument reads on: one and two integrations classified, one unclassified. */
const INTEGRATIONS = [
  [1, true],
  [2, true],
  [1, false],
] as const

/** The integration's own program, `integrate` integrations, classified or not, as an instrument reads on it. */
export const integrationProgram = (integrate: number, classified: boolean) =>
  integrateShader(1, integrate, 0, [4, 2], false, false, 1, classified)

/** Asserts the entry `entry` of `wgsl` assembles after the integration's own program of each of `integrations` (its count, classified). */
export function assemblesOnIntegration(
  wgsl: string,
  entry: string,
  integrations: readonly (readonly [number, boolean])[] = INTEGRATIONS,
) {
  for (const [integrate, classified] of integrations) {
    assertProgramAssembles(
      `${integrationProgram(integrate, classified)}\n${wgsl}`,
      entry,
      `integrate ${integrate}`,
    )
  }
}

/** Asserts the pixel instrument `kind` is asked by its display pixel (`${kind}:x,y`) at the segments `segments` names, read as `at`,
 *  and refuses each of `refused`. */
export function asksPixel(
  kind: string,
  pixel: readonly [number, number],
  segments: string,
  at: readonly string[],
  refused: readonly string[],
) {
  assert.deepEqual(readInstrument(`${kind}:${pixel[0]},${pixel[1]}`, segments), {
    kind,
    pixel,
    at,
  })
  for (const bad of refused) assert.throws(() => readInstrument(bad, 'a'), /BENCH_INSTRUMENT/, bad)
}
