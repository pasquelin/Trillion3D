// The bodies an avatar's arm passes through, read under its node only once a body under it was made or
// let go of, or its tree changed, never per sweep: one named by itself, several by an ignore set
// sent when they change and given back, emptied, for the next avatar.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createIgnoreSetIds, avatarBodies } from './avatarBodies.ts'

/** An avatar of a group holding an arm holding a wheel, the arm's body 7; each read of the bodies
 *  under it counted and each set written kept. */
function avatarScene() {
  const avatar = new Object3D(),
    arm = new Object3D(),
    wheel = new Object3D()
  avatar.add(arm)
  arm.add(wheel)
  const ids = new Map<Object3D, number>([[arm, 7]])
  const seen = { read: 0 },
    sent: [number, number[]][] = []
  const sets = createIgnoreSetIds()
  const bodiesOf = (node: Object3D) =>
    avatarBodies(
      node,
      (nodes, out) => {
        seen.read++
        for (const [part, id] of ids) if (nodes.has(part)) out.push(id)
      },
      (set, list) => void sent.push([set, Array.from(list)]),
      sets,
    )
  return { avatar, arm, wheel, ids, seen, sent, sets, bodiesOf }
}

test('an avatar passes through its one body by itself, its several by an ignore set sent as they change', () => {
  const { avatar, arm, wheel, ids, seen, sent, bodiesOf } = avatarScene()
  const own = bodiesOf(avatar)
  // A group with no body of its own, its child's body: that one alone, no set.
  assert.deepEqual([own.body(), own.set()], [7, 0])
  const walked = seen.read
  for (let sweep = 0; sweep < 10; sweep++) {
    own.body()
    own.set()
  }
  assert.equal(seen.read, walked, 'no sweep walks the node again')
  // A body made elsewhere, or a tree changed elsewhere: nothing read again.
  own.heard(new Object3D(), 9, true)
  own.moved(new Object3D())
  own.heard(new Object3D(), 9, false)
  own.body()
  assert.equal(seen.read, walked, 'a change elsewhere walks nothing')
  // A body made under it: both, by the first set, sent sorted once.
  ids.set(wheel, 2)
  own.heard(wheel, 2, true)
  assert.deepEqual([own.body(), own.set()], [NO_INDEX, 1])
  assert.deepEqual(sent, [[1, [2, 7]]])
  // Read again unchanged — its tree moved under it —: nothing sent.
  own.moved(arm)
  own.set()
  assert.equal(sent.length, 1, 'the same bodies are not sent again')
  // A body moved under it, made long before: read through the tree's change.
  const visitor = new Object3D()
  ids.set(visitor, 4)
  wheel.add(visitor)
  own.moved(wheel)
  assert.deepEqual([own.body(), own.set()], [NO_INDEX, 1])
  assert.deepEqual(sent.at(-1), [1, [2, 4, 7]])
  wheel.remove(visitor)
  ids.delete(visitor)
  own.moved(wheel)
  // One of its bodies let go of: one left, the set given back emptied.
  ids.delete(wheel)
  own.heard(wheel, 2, false)
  assert.deepEqual([own.body(), own.set()], [7, 0])
  assert.deepEqual(sent.at(-1), [1, []])
  // Its last body let go of: none.
  ids.clear()
  own.heard(arm, 7, false)
  assert.deepEqual([own.body(), own.set()], [NO_INDEX, 0])
})

test('an avatar let go of gives its set back, emptied, and the next avatar takes it again', () => {
  const { avatar, ids, wheel, sent, bodiesOf } = avatarScene()
  ids.set(wheel, 2)
  const first = bodiesOf(avatar)
  assert.equal(first.set(), 1)
  first.dispose()
  assert.deepEqual(sent.at(-1), [1, []], 'the module holds nothing for the set given back')
  const other = new Object3D(),
    wing = new Object3D()
  other.add(wing)
  ids.set(other, 4).set(wing, 5)
  assert.equal(bodiesOf(other).set(), 1, 'the set given back is taken again')
  assert.equal(bodiesOf(avatar).set(), 2, 'a new one only while the first is held')
})

test('the ignore sets’ ids: one given back is taken again before a new one is made', () => {
  const sets = createIgnoreSetIds()
  assert.deepEqual([sets.take(), sets.take(), sets.take()], [1, 2, 3])
  sets.give(2)
  sets.give(1)
  assert.deepEqual([sets.take(), sets.take(), sets.take()], [1, 2, 4])
})
