// The meshes a change list takes away while it brings others are drawn until those draw, then let
// go together (`leaving.ts`): the rule alone, its meshes plain objects.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { leave, settle, type Leavings } from './leaving.ts'
import { LIVE_MS } from './residentWait.ts'

const meshes = (count: number) =>
  Array.from({ length: count }, (_, k) => ({ k }) as unknown as Mesh)
const drawn = () => true

test('a list that brings none lets what it takes go at once; one that brings some keeps what it takes drawn until they draw', () => {
  const leavings: Leavings = []
  const [a, b, c, d] = meshes(4)
  assert.deepEqual(leave(leavings, [a], [], drawn), [a], 'nothing came: gone at once')
  assert.deepEqual(
    leave(leavings, [b], [c], (mesh) => mesh !== b),
    [b],
    'drawn from no row',
  )
  assert.deepEqual(leave(leavings, [d], [c], drawn), [], 'drawn until its copy draws')
  assert.deepEqual(
    settle(leavings, () => false, 16),
    [],
    'its copy draws not yet',
  )
  assert.deepEqual(
    settle(leavings, (mesh) => mesh === c, 16),
    [d],
    'gone as its copy draws',
  )
  assert.equal(leavings.length, 0)
})

test('a list waits for every mesh it brought, `LIVE_MS` of steps at most', () => {
  const leavings: Leavings = []
  const [a, b, c] = meshes(3)
  leave(leavings, [a], [b, c], drawn)
  assert.deepEqual(
    settle(leavings, (mesh) => mesh === b, 16),
    [],
    'one of two draws',
  )
  assert.deepEqual(
    settle(leavings, () => false, LIVE_MS - 17),
    [],
    'waited less than its bound',
  )
  assert.deepEqual(
    settle(leavings, () => false, 1),
    [a],
    'its bound reached',
  )
})

test('a mesh brought that leaves before it draws hands the wait on to what replaces it, or ends it', () => {
  const leavings: Leavings = []
  const [a, b, c, d, e] = meshes(5)
  leave(leavings, [a], [b], drawn)
  // Rebuilt again before it drew: `a` waits for `c` now, `b` gone at once.
  assert.deepEqual(
    leave(leavings, [b], [c], () => false),
    [b],
  )
  assert.deepEqual(
    settle(leavings, (mesh) => mesh === b, 16),
    [],
    'b drawing frees nothing',
  )
  assert.deepEqual(
    settle(leavings, (mesh) => mesh === c, 16),
    [a],
  )
  leave(leavings, [d], [e], drawn)
  // Taken away with nothing in its place: what waited for it goes.
  assert.deepEqual(leave(leavings, [e], [], drawn), [e, d])
  assert.equal(leavings.length, 0)
  // One of two brought rebuilt: `a` waits for the other and the rebuilt one.
  leave(leavings, [a], [b, c], drawn)
  leave(leavings, [b], [d], () => false)
  assert.deepEqual(
    settle(leavings, (mesh) => mesh === d, 16),
    [],
    'c on its way',
  )
  assert.deepEqual(
    settle(leavings, (mesh) => mesh === c || mesh === d, 16),
    [a],
  )
})

test('a mesh brought back while it leaves stays', () => {
  const leavings: Leavings = []
  const [a, b] = meshes(2)
  leave(leavings, [a], [b], drawn)
  // Undone before its copy drew: `a` back, its copy gone.
  assert.deepEqual(
    leave(leavings, [b], [a], () => false),
    [b],
  )
  assert.deepEqual(settle(leavings, drawn, 16), [], 'a stays')
  assert.equal(leavings.length, 0)
})
