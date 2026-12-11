// The orbit's pivot under the pointer at its press (`world.controls.pivotAtPointer`): the rays cast while the pointer hovers — one in
// flight, the last place asked again — make the answer ready, and a press takes it at once; nothing is cast while the setting is off or
// a button is held, and the listeners go with the world.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { trackPointerPivot } from './pointerPivot.ts'
import type { CanvasPoint } from '../raycast.ts'
import { microtaskTurns } from '../../../../../../tests/kit/turns.ts'

/** A probe whose answers the test hands out by hand. */
function heldProbe() {
  const asked: CanvasPoint[] = []
  const pending: Array<(answer: { point: Vector3 } | null) => void> = []
  return {
    asked,
    probe: (at: CanvasPoint) => {
      asked.push(at)
      return new Promise<{ point: Vector3 } | null>((resolve) => pending.push(resolve))
    },
    answer: async (point: Vector3 | null) => {
      pending.shift()!(point && { point })
      // The answer's own callbacks, then the ask it may send again.
      await microtaskTurns(4)
    },
  }
}

test('a press takes the point the hover found, at once; over nothing, the target', async () => {
  const surface = fixtureSurface(400)
  const controls = { pivotAtPointer: true, pivot: null as Vector3 | null }
  const { asked, probe, answer } = heldProbe()
  const stop = trackPointerPivot(surface.element, controls, probe)
  surface.fire('pointermove', { offsetX: 10, offsetY: 20, buttons: 0 })
  surface.fire('pointermove', { offsetX: 30, offsetY: 40, buttons: 0 })
  assert.deepEqual(asked, [{ x: 10, y: 20 }], 'one ray in flight')
  await answer(new Vector3(1, 2, 3))
  assert.deepEqual(asked.at(-1), { x: 30, y: 40 }, 'the last place asked again once it answered')
  surface.fire('pointerdown', { button: 0 })
  assert.deepEqual(
    controls.pivot && [controls.pivot.x, controls.pivot.y, controls.pivot.z],
    [1, 2, 3],
  )
  await answer(null)
  surface.fire('pointerdown', { button: 0 })
  assert.equal(controls.pivot, null, 'over nothing, the target')
  stop()
  assert.equal(surface.listeners(), 0, 'its listeners go with it')
})

test('nothing is cast while the setting is off or a button is held, and a press leaves the pivot', () => {
  const surface = fixtureSurface(400)
  const kept = new Vector3(4, 5, 6)
  const controls = { pivotAtPointer: false, pivot: kept as Vector3 | null }
  const { asked, probe } = heldProbe()
  trackPointerPivot(surface.element, controls, probe)
  surface.fire('pointermove', { offsetX: 10, offsetY: 20, buttons: 0 })
  surface.fire('pointerdown', { button: 0 })
  assert.deepEqual(asked, [])
  assert.equal(controls.pivot, kept)
  controls.pivotAtPointer = true
  surface.fire('pointermove', { offsetX: 10, offsetY: 20, buttons: 1 })
  assert.deepEqual(asked, [], 'a drag casts nothing')
})
