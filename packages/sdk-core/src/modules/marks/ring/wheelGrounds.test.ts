// A vehicle's wheels' grounds and tyre's law are read once a step for its marks and its sounds: the
// sounds hear the step its marks read without reading it again, and read it themselves where the
// marks read none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveVehicleMarks } from './vehicleMarksRead.ts'
import { carAt, GROUNDS, markRig } from './marks.fixture.ts'
import { groundsOf, heardWheelGrounds, WHEEL_GROUND } from './wheelGrounds.ts'

test('the sounds hear the step the marks read, unread again; then read their own', () => {
  const rig = markRig()
  const marks = resolveVehicleMarks(rig.made.spec.marks, false)
  rig.step((w) => ({ ...carAt(0)(w), along: 6, body: GROUNDS.asphalt }))
  const laid = groundsOf(rig.made).state[WHEEL_GROUND.rubber]
  assert.ok(laid > 0, 'a slide lays rubber')
  // Words of no wheel on the ground: a read of them would hear none.
  const none = new Float32Array(rig.floats.length)
  const heard = heardWheelGrounds(rig.made, marks, rig.words, none, 0)
  assert.equal(heard.state[WHEEL_GROUND.rubber], laid, 'the marks’ read, heard as it stood')
  const again = heardWheelGrounds(rig.made, marks, rig.words, none, 0)
  assert.equal(again.state[WHEEL_GROUND.on], 0, 'heard once: the next read anew, off the ground')
})

test('marks off, the sounds read the grounds themselves', () => {
  const rig = markRig()
  rig.made.set({ marks: { enabled: false } })
  rig.step((w) => ({ ...carAt(0)(w), along: 6 }))
  assert.equal(groundsOf(rig.made).fresh, false, 'no marks read')
  const marks = resolveVehicleMarks(rig.made.spec.marks, false)
  const heard = heardWheelGrounds(rig.made, marks, rig.words, rig.floats, 0)
  assert.ok(heard.state[WHEEL_GROUND.rubber] > 0, 'read from the words')
})
