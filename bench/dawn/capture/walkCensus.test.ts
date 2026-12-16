// The census of a probe behind the pixel's surface (`walkCensus.ts`, #1598): its entry assembling on the integration's own program
// (every name it calls the engine's at hand), and its line. Mutant, red here: the entry calling a function the engine no longer holds
// (`spJitterOffset`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { CENSUS_WGSL, censusLine } from './walkCensus.ts'
import { assemblesOnIntegration } from './instrument.fixture.ts'

test('the census’s entry assembles on the integration’s own program, reduced or not', () => {
  assemblesOnIntegration(CENSUS_WGSL, 'walkCensus', [
    [1, true],
    [2, true],
  ])
})

test('the census’s line', () => {
  assert.equal(
    censusLine([100, 12, 3]),
    "[bench] van-pose   (s) census: 100 lit cells; 12 lose more than a 256th of their corners' weight to the term behind " +
      'the surface, 3 more than an eighth',
  )
})
