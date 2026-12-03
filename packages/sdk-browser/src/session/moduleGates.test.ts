// The one reading of a slot module's word on a session (`slotGateRuns`): absent where no world
// opened the session, which then draws as if every module ran.
import test from 'node:test'
import assert from 'node:assert/strict'
import { slotGateRuns } from './moduleGates.ts'

test('a slot module runs where its gate is drawn or where no world opened the session', () => {
  assert.equal(slotGateRuns(undefined), true, 'no gate: a measurement’s session')
  assert.equal(slotGateRuns({ drawn: true }), true)
  assert.equal(slotGateRuns({ drawn: false }), false)
})
