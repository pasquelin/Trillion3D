// The census of a probe behind the pixel's surface (`walkCensus.ts`, #1598): its entry assembling on the integration's own program
// (every name it calls the engine's at hand), and its line. Mutant, red here: the entry calling a function the engine no longer holds
// (`spJitterOffset`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { assertProgramAssembles } from '../../../packages/sdk-browser/src/gpu/core/wgslNames.fixture.ts'
import { integrateShader } from '../../../packages/sdk-browser/src/lighting/bounce/screen/integratePassWgsl.ts'
import { CENSUS_WGSL, censusLine } from './walkCensus.ts'

test('the census’s entry assembles on the integration’s own program, reduced or not', () => {
  for (const integrate of [1, 2]) {
    const code = integrateShader(1, integrate, 0, [4, 2], false, false, 1, true)
    assertProgramAssembles(`${code}\n${CENSUS_WGSL}`, 'walkCensus', `integrate ${integrate}`)
  }
})

test('the census’s line', () => {
  assert.equal(
    censusLine([100, 12, 3]),
    "[bench] van-pose   (s) census: 100 lit cells; 12 lose more than a 256th of their corners' weight to the term behind " +
      'the surface, 3 more than an eighth',
  )
})
