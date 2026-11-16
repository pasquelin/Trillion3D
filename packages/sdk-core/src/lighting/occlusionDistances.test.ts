// The sky light's occlusion distances split between the meshes' fields and the global one, written
// into the record a frame holds (`occlusionDistances`): one record a frame reuses, where each call
// made one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { occlusionDistances } from './globalDistanceField.ts'
import type { GlobalDistanceFieldSettings } from '../contracts/globalDistanceFieldOptions.ts'

const settingsOf = (globalDistanceField: boolean) =>
  ({ globalDistanceField, globalDistanceFieldStartDistance: 100 }) as GlobalDistanceFieldSettings

test('the distances are written into the record given, held to 2 .. 3000, the global one past its start', () => {
  const out = { object: -1, global: -1 }
  assert.equal(occlusionDistances(settingsOf(true), 500, out), out, 'the record given')
  assert.deepEqual(out, { object: 100, global: 500 })
  occlusionDistances(settingsOf(true), 50, out)
  assert.deepEqual(out, { object: 50, global: 0 }, 'short of the start: the meshes alone')
  occlusionDistances(settingsOf(false), 5000, out)
  assert.deepEqual(out, { object: 3000, global: 0 }, 'no global field: the meshes take it all')
  assert.deepEqual(occlusionDistances(settingsOf(true), 1), { object: 2, global: 0 })
})
