// The census of a probe behind the pixel's surface (`walkCensus.ts`, #1598): which census an engine's integration takes, and its line.
import test from 'node:test'
import assert from 'node:assert/strict'
import { integrateShader } from '../../../packages/sdk-browser/src/lighting/bounce/screen/integratePassWgsl.ts'
import { censusLine, kindOf } from './walkCensus.ts'

test('the census follows the engine at hand: the behind weight here, the walk’s list of round 12, neither before', () => {
  const code = integrateShader(1, 1, 0, [4, 2], false, false, 1, true)
  assert.equal(kindOf(code), 'weighed')
  // What the weighed census calls, as this engine writes it.
  assert.match(code, /fn spEyeNormal\(pixel:vec2u,P:vec3f,z:f32,N:vec3f\)->vec3f\{/)
  assert.match(
    code,
    /fn spInterpolation\(pixel:vec2u,noise:vec2f,P:vec3f,N:vec3f,depth:f32,foliage:bool,seen:vec3f\)->SpWeights\{/,
  )
  assert.equal(kindOf('fn spBehindCorners(read:SpPick,pixel:vec2u,s:SpSurface)->u32{'), 'walked')
  assert.equal(kindOf('fn spIntegrate('), undefined)
})

test('the census’s line', () => {
  assert.equal(
    censusLine('walked', [100, 60, 40, 30, 10, 5, 2, 0]),
    '[bench] van-pose   (s) census: 100 lit cells; 60 with probes that disagree; 40 listed for the walk (30 with a probe ' +
      'listed behind the surface, 10 in front only); 7 written again (5 a probe behind left out, 2 in front only)',
  )
  assert.equal(
    censusLine('weighed', [100, 12, 3, 0, 0, 0, 0, 0]),
    "[bench] van-pose   (s) census: 100 lit cells; 12 lose more than a 256th of their corners' weight to the term behind " +
      'the surface, 3 more than an eighth',
  )
})
