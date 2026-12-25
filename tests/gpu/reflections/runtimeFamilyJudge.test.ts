// The run-time proxy's family tallies its decided and failing pixels by the shape their mirror ray meets first
// (`judge`, `byShape`): a shape the reflection loses whole — absent from the traced scene, so an emitter shows
// nothing and a dark body what stands behind it — fails all of its pixels while its neighbours of the same kind pass.
import test from 'node:test'
import assert from 'node:assert/strict'
import { judge } from './runtimeFamilyExpect.ts'
import { familyCase } from './runtimeFamilyCases.ts'

const pixel = (index: number, hit: number, expected: [number, number, number]) => ({
  index,
  expected,
  at: [index, 0] as [number, number],
  hit,
  point: [0, 0, 0] as [number, number, number],
  view: [0, 1, 0] as [number, number, number],
})

test('the family tallies the failing pixels by the shape their mirror ray meets first', () => {
  const c = familyCase(23)
  const decided = [
    pixel(0, 0, [1, 1, 1]),
    pixel(1, 0, [1, 1, 1]),
    pixel(2, 5, [0, 0, 0]),
    pixel(3, -1, [0, 0, 0]),
  ]
  // Shape 0 shown, shape 5 (dark) showing a light behind it, the sky black.
  const samples = [1, 1, 1, 1, 1, 1, 2, 2, 2, 0, 0, 0]
  const { byShape } = judge(decided, samples, c)
  assert.deepEqual(byShape, { 0: [0, 2], 5: [1, 1] })
})
