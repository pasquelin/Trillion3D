// A placement of an instanced mesh hidden or shown again (`setVisibleAt`): told to its world as a
// write of it alone, only when it changes; read back by `getVisibleAt`; kept by a copy; left out of
// the placements the mesh draws (`shownPlacements`); refused by name past the capacity or given no
// boolean, nothing told.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from './index.ts'
import { geometry } from '../geometry/index.ts'
import { shownPlacements } from './instancedMesh.ts'
import type { SceneLink } from './sceneLink.ts'

/** An instanced mesh of `capacity` placements in a world recording what it is told. */
function linked(capacity: number) {
  const told: [number, number][] = []
  const mesh = object.instanced(geometry.box(1, 1, 1), undefined, capacity)
  const instances = (_: unknown, from: number, to: number) => void told.push([from, to])
  mesh._link = { instances } as unknown as SceneLink
  return { mesh, told }
}

/** Whether each of `mesh`'s placements is shown. */
const shownOf = (mesh: { getVisibleAt(at: number): boolean; instanceMatrix: { count: number } }) =>
  Array.from({ length: mesh.instanceMatrix.count }, (_, at) => mesh.getVisibleAt(at))

test('a placement hidden or shown again is told alone, once it changes, and reads back', () => {
  const { mesh, told } = linked(4)
  assert.deepEqual(shownOf(mesh), [true, true, true, true], 'every one shown at first')
  mesh.setVisibleAt(2, false)
  mesh.setVisibleAt(2, false)
  assert.deepEqual(shownOf(mesh), [true, true, false, true])
  assert.deepEqual(told, [[2, 2]], 'the second hide changes nothing')
  mesh.setVisibleAt(0, true)
  mesh.setVisibleAt(2, true)
  assert.deepEqual(told, [
    [2, 2],
    [2, 2],
  ])
  assert.deepEqual(shownOf(mesh), [true, true, true, true])
})

test('the placements drawn are those of the count that are shown, a copy keeping which', () => {
  const { mesh } = linked(5)
  mesh.setVisibleAt(1, false)
  mesh.setVisibleAt(4, false)
  mesh.count = 4
  assert.deepEqual(shownPlacements(mesh), [0, 2, 3])
  const clone = mesh.clone()
  assert.deepEqual(shownOf(clone), [true, false, true, true, false])
  assert.deepEqual(shownPlacements(clone), [0, 2, 3])
  // A copy of a mesh hiding none shows every one again.
  clone.copy(object.instanced(geometry.box(1, 1, 1), undefined, 5))
  assert.deepEqual(shownOf(clone), [true, true, true, true, true])
})

test('a visibility the mesh cannot take is refused by name, nothing told', () => {
  const { mesh, told } = linked(3)
  const refused = { code: 'INVALID_INSTANCES' }
  assert.throws(() => mesh.setVisibleAt(3, false), refused)
  assert.throws(() => mesh.setVisibleAt(-1, false), refused)
  assert.throws(() => mesh.setVisibleAt(1, 0 as unknown as boolean), refused)
  assert.throws(() => mesh.getVisibleAt(1.5), refused)
  assert.deepEqual([told, shownOf(mesh)], [[], [true, true, true]])
})
