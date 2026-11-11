// The meshes a change set takes away while it brings others are drawn until those draw, then let
// go together (`leaving.ts`): the rule alone, its meshes plain objects; what a set brought is the
// set its list awaits, every one of them asked, warmed `WARMUP_FRAMES` frames at most once all of
// them draw, the whole wait bounded by `LIVE_MS` on the world's clock.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { leave, settle, waits, type Arrival, type Leavings } from './leaving.ts'
import type { Walks } from './models/modelArrivalCode.ts'
import { LIVE_MS } from './residentWait.ts'

/** The frames a set warms what it brought at most: Unreal's `wp.Runtime.HLOD.WarmupNumFrames`. */
const WARMUP_FRAMES = 5

/** The time a frame spans on the world's clock, in milliseconds. */
const FRAME = 16

const meshes = (count: number) =>
  Array.from({ length: count }, (_, k) => ({ k }) as unknown as Mesh)
const drawn = () => true

/** An arrival that says `nodes` draw whole, every other one coming. */
const whole =
  (...nodes: Object3D[]) =>
  (node: Object3D): Arrival =>
    nodes.includes(node) ? 'whole' : 'coming'

test('a list that brings none lets what it takes go at once; one that brings some keeps what it takes drawn until they draw', () => {
  const leavings: Leavings = []
  const [a, b, c, d] = meshes(4)
  assert.deepEqual(
    leave(leavings, new Set([a]), new Set(), drawn),
    [a],
    'nothing came: gone at once',
  )
  assert.deepEqual(
    leave(leavings, new Set([b]), new Set([c]), (mesh) => mesh !== b),
    [b],
    'drawn from no row',
  )
  assert.deepEqual(
    leave(leavings, new Set([d]), new Set([c]), drawn),
    [],
    'drawn until its copy draws',
  )
  assert.deepEqual(settle(leavings, whole(), FRAME), [], 'its copy draws not yet')
  assert.deepEqual(settle(leavings, whole(c), FRAME), [d], 'gone as its copy draws')
  assert.equal(leavings.length, 0)
})

test('a list waits on every mesh it brought while one is coming; once all draw, `WARMUP_FRAMES` frames at most', () => {
  const leavings: Leavings = []
  const [a, b, c] = meshes(3)
  leave(leavings, new Set([a]), new Set([b, c]), drawn)
  const coming = (node: Object3D): Arrival => (node === b ? 'drawn' : 'coming')
  for (let frame = 0; frame < 3 * WARMUP_FRAMES; frame++)
    assert.deepEqual(settle(leavings, coming, FRAME), [], 'one of two coming: no bound yet')
  const drawing = (): Arrival => 'drawn'
  for (let frame = 0; frame < WARMUP_FRAMES; frame++) {
    assert.deepEqual(settle(leavings, drawing), [], 'a call that is no frame counts none')
    assert.deepEqual(settle(leavings, drawing, FRAME), [], `warmed ${frame + 1} frames`)
  }
  assert.deepEqual(settle(leavings, drawing, FRAME), [a], 'swapped the frame after, drawn coarse')
})

test('a mesh brought that leaves before it draws hands the wait on to what replaces it, or ends it', () => {
  const leavings: Leavings = []
  const [a, b, c, d, e] = meshes(5)
  leave(leavings, new Set([a]), new Set([b]), drawn)
  // Rebuilt again before it drew: `a` waits for `c` now, `b` gone at once.
  assert.deepEqual(
    leave(leavings, new Set([b]), new Set([c]), () => false),
    [b],
  )
  assert.deepEqual(settle(leavings, whole(b), FRAME), [], 'b drawing frees nothing')
  assert.deepEqual(settle(leavings, whole(c), FRAME), [a])
  leave(leavings, new Set([d]), new Set([e]), drawn)
  // Taken away with nothing in its place: what waited for it goes.
  assert.deepEqual(leave(leavings, new Set([e]), new Set(), drawn), [e, d])
  assert.equal(leavings.length, 0)
  // One of two brought rebuilt: `a` waits for the other and the rebuilt one.
  leave(leavings, new Set([a]), new Set([b, c]), drawn)
  leave(leavings, new Set([b]), new Set([d]), () => false)
  assert.deepEqual(settle(leavings, whole(d), FRAME), [], 'c on its way')
  assert.deepEqual(settle(leavings, whole(c, d), FRAME), [a])
})

test('a mesh brought back while it leaves stays', () => {
  const leavings: Leavings = []
  const [a, b] = meshes(2)
  leave(leavings, new Set([a]), new Set([b]), drawn)
  // Undone before its copy drew: `a` back, its copy gone.
  assert.deepEqual(
    leave(leavings, new Set([b]), new Set([a]), () => false),
    [b],
  )
  assert.deepEqual(settle(leavings, whole(a, b), FRAME), [], 'a stays')
  assert.equal(leavings.length, 0)
})

test('a node brought back while it leaves is awaited by none, whatever else its set brings', () => {
  const leavings: Leavings = []
  const [a, b, c, d] = meshes(4)
  leave(leavings, new Set([a]), new Set([b]), drawn)
  // `c` taken away, `a` brought back and `d` brought: `a` drawn as it is, `c` waits on `d` alone.
  const brought = new Set([a, d])
  assert.deepEqual(leave(leavings, new Set([c]), brought, drawn), [])
  assert.deepEqual([...brought], [d], 'the set awaits what it brought new')
  assert.equal(waits(leavings, a, 'awaited'), false, 'a held hidden by none')
  assert.equal(waits(leavings, c, 'leavers'), true, 'c drawn till d draws')
})

test('a node leaving is told apart', () => {
  const leavings: Leavings = []
  const [a, b, c] = meshes(3)
  leave(leavings, new Set([a, b]), new Set([c]), drawn)
  assert.deepEqual(
    [a, b, c].map((node) => waits(leavings, node, 'leavers')),
    [true, true, false],
  )
  assert.deepEqual(settle(leavings, whole(c), FRAME), [a, b])
  assert.equal(waits(leavings, c, 'awaited'), false, 'its set gone')
})

test('each node a set awaits is asked, one not drawn never stopping the asks of the others', () => {
  const leavings: Leavings = []
  const [a, b, c] = meshes(3)
  leave(leavings, new Set([a]), new Set([b, c]), drawn)
  const asked: Object3D[] = []
  settle(leavings, (node) => (asked.push(node), 'coming'), FRAME)
  assert.deepEqual(asked, [b, c], 'its pages asked meanwhile')
})

test(`a set whose brought node neither draws nor fails waits ${LIVE_MS} ms at most on the world's clock`, () => {
  const leavings: Leavings = []
  const [a, b] = meshes(2)
  leave(leavings, new Set([a]), new Set([b]), drawn)
  const coming = (): Arrival => 'coming'
  const step = 100
  for (let waited = step; waited < LIVE_MS; waited += step) {
    assert.deepEqual(settle(leavings, coming), [], 'a call that is no frame counts none')
    assert.deepEqual(settle(leavings, coming, step), [], `waited ${waited} ms`)
  }
  assert.deepEqual(settle(leavings, coming, step), [a], 'let go as the bound passes')
  assert.equal(leavings.length, 0, 'the view settles')
})

test('a set keeps where the answer of each node it awaits stands: handed on, kept; another set, its own', () => {
  const leavings: Leavings = []
  const [a, b, c, d, e, f] = meshes(6)
  const asked = new Map<Object3D, Walks>()
  const walking = (node: Object3D, walks: Walks): Arrival => {
    asked.set(node, walks)
    if (!walks.has(node)) walks.set(node, { source: 0, row: 0, whole: 0 })
    return 'coming'
  }
  leave(leavings, new Set([a]), new Set([b, c]), drawn)
  settle(leavings, walking, FRAME)
  const walk = asked.get(c)!.get(c)
  // `b` rebuilt as `d` before it drew: the set that takes `b` away waits for `c` and `d`.
  leave(leavings, new Set([b]), new Set([d]), () => false)
  settle(leavings, walking, FRAME)
  assert.equal(asked.get(c), asked.get(d), 'one set awaits both')
  assert.equal(asked.get(c)!.get(c), walk, "c's walk goes on")
  leave(leavings, new Set([e]), new Set([f]), drawn)
  settle(leavings, walking, FRAME)
  assert.notEqual(asked.get(f), asked.get(c), 'a set of its own walks from the start')
})

test('a set that takes away all an earlier set brought awaits none of them: what it brings alone holds what that one took', () => {
  const leavings: Leavings = []
  const [a, b, c, d] = meshes(4)
  leave(leavings, new Set([a]), new Set([b, c]), drawn)
  // Both rebuilt as one before either drew: `c`, let go with `b`, is awaited no more.
  assert.deepEqual(
    leave(leavings, new Set([b, c]), new Set([d]), () => false),
    [b, c],
  )
  assert.deepEqual([...leavings[0]!.awaited], [d], 'd alone awaited')
  assert.deepEqual(settle(leavings, whole(d), FRAME), [a], 'a goes as d draws')
})

test(`a set handed on keeps the wait its first made: a set rebuilt every frame still lets go after ${LIVE_MS} ms`, () => {
  const leavings: Leavings = []
  const [a, b, c] = meshes(3)
  leave(leavings, new Set([a]), new Set([b]), drawn)
  const coming = (): Arrival => 'coming'
  const step = 100
  for (let waited = step; waited < LIVE_MS; waited += step)
    assert.deepEqual(settle(leavings, coming, step), [], `waited ${waited} ms`)
  // `b` rebuilt as `c` before it drew: the wait goes on.
  leave(leavings, new Set([b]), new Set([c]), () => false)
  assert.deepEqual(settle(leavings, coming, step), [a], 'let go as the bound passes')
})

test('a node a set hands on to warms its own frames, as Unreal warms an HLOD object new to it from the start', () => {
  const leavings: Leavings = []
  const [a, b, c, d] = meshes(4)
  leave(leavings, new Set([a]), new Set([b, c]), drawn)
  const drawing = (): Arrival => 'drawn'
  for (let frame = 0; frame < WARMUP_FRAMES - 1; frame++) settle(leavings, drawing, FRAME)
  // `c` rebuilt as `d` once warmed four frames: `d` warms its own five, then swapped.
  leave(leavings, new Set([c]), new Set([d]), () => false)
  for (let frame = 0; frame < WARMUP_FRAMES; frame++)
    assert.deepEqual(settle(leavings, drawing, FRAME), [], `d warmed ${frame + 1} frames`)
  assert.deepEqual(settle(leavings, drawing, FRAME), [a], 'swapped the frame after')
})
