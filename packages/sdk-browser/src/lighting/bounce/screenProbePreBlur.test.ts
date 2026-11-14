// The pre-blur near what moves alone (`temporalWgsl.ts`, `spPreBlur`): the pixel and its neighbours on its surface, the mean of their
// light and of their occlusion and the deviation of each mean, and the stop that keeps a neighbour on the pixel's side of an occluder's
// edge (what the temporal pass asks of it: `screenProbeNearMovers.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { preBlur } from './preBlur.fixture.ts'

test('the pre-blur: the pixel and its eight neighbours on its surface, their mean and its deviation over their count', () => {
  const plane = preBlur(0, 1)
  assert.equal(plane.support, 9, 'eight neighbours of weight one and the pixel')
  const mean = (0.5 + 8) / 9
  assert.ok(Math.abs(plane.light[0]! - mean) < 1e-9, `${plane.light}`)
  const deviation = Math.sqrt(((0.25 + 8) / 9 - mean * mean) / 9)
  assert.ok(
    Math.abs(plane.deviation[0]! - deviation) < 1e-9,
    `${plane.deviation}, not ${deviation}`,
  )
  const off = preBlur(5, 1)
  assert.deepEqual(
    [off.support, off.light[0], off.deviation[0]],
    [1, 0.5, 0],
    'half a depth off the plane: none, the pixel alone',
  )
  assert.equal(preBlur(0, 1, 0).support, 1, 'a neighbour that read no probe gives nothing')
})

test('the pre-blur of the occlusion: the pixel’s and its neighbours’ by the same weights, the deviation of their mean', () => {
  const plane = preBlur(0, 1)
  const mean = (0.5 + 8 * 0.8) / 9
  assert.ok(Math.abs(plane.occlusion[3]! - mean) < 1e-9, `${plane.occlusion}`)
  const deviation = Math.sqrt(((0.25 + 8 * 0.64) / 9 - mean * mean) / 9)
  assert.ok(
    Math.abs(plane.occlusionDeviation[3]! - deviation) < 1e-9,
    `${plane.occlusionDeviation}, not ${deviation}`,
  )
  assert.equal(preBlur(5, 1).occlusion[3], 0.5, 'off the plane: the pixel’s own')
})

test('the pre-blur weighs its neighbours on the pixel’s side of an occluder’s edge alone, either way: their occlusion within the stop', () => {
  // Left of the pixel a wheel's live darkness (occlusion 0.2, no light), right of it the road (0.8, light one). A road pixel the darkness
  // just left, stopped at its 3 × 3 mean 0.8, took the darkness eight pixels away into its box's centre: the smear behind the wheel.
  const road = preBlur(0, 1, 1, Infinity, 0, { stop: [0.8, 0.05], left: 0.2 })
  const wheel = preBlur(0, 1, 1, Infinity, 0, { stop: [0.2, 0.05], left: 0.2 })
  assert.equal(
    preBlur(0, 1, 1, Infinity, 0, { stop: [0, 0], left: 0.2 }).support,
    9,
    'no deviation, no stop: every neighbour weighs',
  )
  assert.ok(
    road.support > 1 && wheel.support > 1,
    `taps on either side: ${road.support}, ${wheel.support}`,
  )
  assert.equal(
    road.support + wheel.support,
    10,
    'each neighbour weighs on its own side alone, the brighter and the darker',
  )
  const share = (road.support - 1) / road.support
  assert.ok(
    Math.abs(road.light[0]! - (0.5 + 0.5 * share)) < 1e-9,
    `the road's light alone: ${road.light}`,
  )
  assert.ok(
    Math.abs(road.occlusion[3]! - (0.5 + 0.3 * share)) < 1e-9,
    `the road's occlusion alone: ${road.occlusion}`,
  )
})
