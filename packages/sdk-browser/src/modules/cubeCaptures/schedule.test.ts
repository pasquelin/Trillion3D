// When a cube capture is captured (`schedule.ts`): on add, on the point or the face settings changing, never on a brightness change;
// again, a face per image, when a change of the scene reaches it (`markReached`, `nextToDraw`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { CUBE_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import { resolveCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import {
  captureKey,
  lookAtCaptures,
  markReached,
  nextToDraw,
  recaptureAll,
  type CaptureHeld,
} from './schedule.ts'
import { touch, untouched } from './reach.ts'
import { translationList } from '../../../../math/src/matrix/matrix4.fixture.ts'

const settings = resolveSettings(CUBE_CAPTURE_RULES, {})
const R = resolveCubeCapture
const done = (held: Map<string, CaptureHeld>, key: (id: string) => string) => {
  for (const [id, h] of held) {
    h.key = key(id)
    h.done = true
  }
}

test('a new capture is due and takes the lowest free layer, a removed one frees its layer', () => {
  const held = new Map<string, CaptureHeld>()
  const a = R({ id: 'a' }),
    b = R({ id: 'b' })
  assert.deepEqual(
    lookAtCaptures(held, [a, b], settings, 4).map((c) => c.id),
    ['a', 'b'],
  )
  assert.deepEqual([held.get('a')!.layer, held.get('b')!.layer], [0, 1])
  lookAtCaptures(held, [b], settings, 4)
  assert.equal(held.has('a'), false)
  lookAtCaptures(held, [b, R({ id: 'c' })], settings, 4)
  assert.equal(held.get('c')!.layer, 0)
})

test('a capture past the capacity is not held', () => {
  const held = new Map<string, CaptureHeld>()
  const due = lookAtCaptures(held, [R({ id: 'a' }), R({ id: 'b' })], settings, 1)
  assert.deepEqual(
    due.map((c) => c.id),
    ['a'],
  )
  assert.equal(held.has('b'), false)
})

test('a moved point or another face setting asks a capture again; a brightness asks none', () => {
  const held = new Map<string, CaptureHeld>()
  const a = R({ id: 'a', matrix: translationList(0) })
  lookAtCaptures(held, [a], settings, 2)
  done(held, () => captureKey(a, settings))
  const due = (c: typeof a, s = settings) => lookAtCaptures(held, [c], s, 2).length
  assert.equal(due(a), 0)
  assert.equal(
    due(R({ id: 'a', matrix: translationList(0), brightness: 3, influenceRadius: 5 })),
    0,
    'the records only',
  )
  assert.equal(due(R({ id: 'a', matrix: translationList(2) })), 1, 'moved')
  assert.equal(
    due(R({ id: 'a', matrix: translationList(0), captureOffset: [0, 1, 0] })),
    1,
    'offset',
  )
  assert.equal(
    due(a, resolveSettings(CUBE_CAPTURE_RULES, { cubeCaptureResolution: 64 })),
    1,
    'side',
  )
  assert.equal(due(a, resolveSettings(CUBE_CAPTURE_RULES, { cubeCaptureSupersample: 2 })), 1)
  recaptureAll(held)
  assert.equal(due(a), 1, 'asked by the host')
})

/** A box capture's matrix: half extents `x`, `y`, `z` metres, its centre at `at` on the x axis. */
const box = (x: number, y: number, z: number, at: number) => [
  x,
  0,
  0,
  0,
  0,
  y,
  0,
  0,
  0,
  0,
  z,
  0,
  at,
  0,
  0,
  1,
]

test('a change of the scene asks again the captures it reaches, none it does not reach', () => {
  const held = new Map<string, CaptureHeld>()
  const hall = R({ id: 'hall', influenceRadius: 5 })
  const room = R({ id: 'room', shape: 'box', matrix: box(2, 1, 1, 20) })
  const both = [hall, room]
  lookAtCaptures(held, both, settings, 4)
  done(held, (id) => captureKey(id === 'hall' ? hall : room, settings))
  const reached = (...boxes: Array<[number[], number?]>) => {
    for (const h of held.values()) h.stale = false
    const t = untouched()
    for (const [b, grow] of boxes) touch(t, b, 0, grow)
    markReached(held, both, t)
    return [...held].filter(([, h]) => h.stale).map(([id]) => id)
  }
  assert.deepEqual(reached([[100, 100, 100, 101, 101, 101]]), [], 'outside every reach')
  assert.deepEqual(reached([[3, 0, 0, 4, 1, 1]]), ['hall'], 'inside the ball')
  assert.deepEqual(reached([[4, 4, 4, 4.5, 4.5, 4.5]]), [], 'in the ball’s box, out of the ball')
  assert.deepEqual(reached([[21.5, 0, 0, 21.8, 0.5, 0.5]]), ['room'], 'inside the box')
  assert.deepEqual(reached([[22.5, 0, 0, 23, 0.5, 0.5]]), [], 'past the box’s face')
  assert.deepEqual(reached([[9, 0, 0, 9, 0, 0], 4.5]), ['hall'], 'a light grown by its range')
  assert.deepEqual(reached([[9, 0, 0, 9, 0, 0], 3]), [], 'a light whose range falls short')
  const all = untouched()
  touch(all, undefined)
  for (const h of held.values()) h.stale = false
  markReached(held, both, all)
  assert.deepEqual(
    [...held.values()].map((h) => h.stale),
    [true, true],
    'the whole world: the sky light',
  )
})

test('the capture being redone goes on first, then one whose key moved whole, then one a change reached, a face', () => {
  const held = new Map<string, CaptureHeld>()
  const a = R({ id: 'a' }),
    b = R({ id: 'b' })
  lookAtCaptures(held, [a, b], settings, 4)
  done(held, (id) => captureKey(id === 'a' ? a : b, settings))
  assert.equal(nextToDraw(held, [a, b], settings), undefined, 'at rest')
  held.get('b')!.stale = true
  assert.deepEqual(nextToDraw(held, [a, b], settings), { capture: b, whole: false })
  held.get('a')!.key = ''
  assert.deepEqual(nextToDraw(held, [a, b], settings), { capture: a, whole: true }, 'the key first')
  assert.deepEqual(
    nextToDraw(held, [a, b], settings, undefined, 'b'),
    { capture: b, whole: false },
    'the faces of one finished before another starts',
  )
  held.get('b')!.key = ''
  assert.deepEqual(
    nextToDraw(held, [a, b], settings, undefined, 'b'),
    { capture: a, whole: true },
    'a capture redone whose key moved is drawn whole instead',
  )
})

test('a capture never made is not redone: it is drawn whole when due', () => {
  const held = new Map<string, CaptureHeld>()
  const a = R({ id: 'a' })
  lookAtCaptures(held, [a], settings, 4)
  // Refused for good: its key held, no cube.
  held.get('a')!.key = captureKey(a, settings)
  const t = untouched()
  touch(t, undefined)
  markReached(held, [a], t)
  assert.equal(nextToDraw(held, [a], settings), undefined)
})
