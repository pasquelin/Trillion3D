// A capture is asked again where a change may show in its cube, read back from the distances it saw
// (`seen.ts`): an object in the room beyond an arch, outside the capture's box, reaches it through
// the arch; one behind a wall it sees reaches it not, nor one beside the arch behind the wall. Until
// what it saw is read back, its reach grown to the box captures it meets stands in (`reach.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { toHalf } from '../../../../math/src/float/half.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { CUBE_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import { resolveCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import { captureKey, lookAtCaptures, markReached, type CaptureHeld } from './schedule.ts'
import { touch, untouched } from './reach.ts'
import { seenFrom, seesBox } from './seen.ts'

const SIDE = 32

/** The distances of a room around the origin, walls 5 m off on every face, but for an arch in the
 *  middle of the +X face (the cube's first, the scene's +X too) through which a room 20 m off shows. */
function roomWithArch() {
  const halves = new Uint16Array(6 * SIDE * SIDE).fill(toHalf(5))
  for (let y = 12; y < 20; y++) for (let x = 12; x < 20; x++) halves[y * SIDE + x] = toHalf(20)
  return { eye: [0, 0, 0], far: seenFrom(halves, SIDE, SIDE)! }
}

/** A box of a metre around `x`, `y`, `z`. */
const near = (x: number, y = 0, z = 0) => [x - 0.5, y - 0.5, z - 0.5, x + 0.5, y + 0.5, z + 0.5]

test('a box seen through the arch may show in the cube; behind a wall, or beside the arch, it does not', () => {
  const seen = roomWithArch()
  assert.equal(seesBox(seen, near(15), 0), true, 'through the arch')
  assert.equal(seesBox(seen, near(4), 0), true, 'in the room, before its wall')
  assert.equal(seesBox(seen, near(-8), 0), false, 'behind the wall')
  assert.equal(seesBox(seen, near(15, 12), 0), false, 'beside the arch, behind the wall')
  assert.equal(seesBox(seen, near(0, 0, 0), 0), true, 'about the eye')
})

test('a texel with no depth, and the sky, are as far as can be; a cube with no depth says nothing', () => {
  const halves = new Uint16Array(6 * SIDE * SIDE).fill(toHalf(5))
  halves[0] = 0
  const far = seenFrom(halves, SIDE, SIDE)!
  assert.equal(far[0], Infinity)
  assert.equal(far[1], 5)
  assert.equal(seenFrom(new Uint16Array(6 * SIDE * SIDE), SIDE, SIDE), undefined)
})

const settings = resolveSettings(CUBE_CAPTURE_RULES, {})
/** A box capture of half extents 5 m about `x` on the x axis. */
const room = (id: string, x: number) =>
  resolveCubeCapture({
    id,
    shape: 'box',
    matrix: [5, 0, 0, 0, 0, 5, 0, 0, 0, 0, 5, 0, x, 0, 0, 1],
  })

test('a painting in the far room reaches the near capture that sees it through the arch, not behind a wall', () => {
  const nearRoom = room('near', 0),
    farRoom = room('far', 20)
  const both = [nearRoom, farRoom]
  const held = new Map<string, CaptureHeld>()
  lookAtCaptures(held, both, settings, 4)
  for (const [id, h] of held) {
    h.key = captureKey(id === 'near' ? nearRoom : farRoom, settings)
    h.done = true
  }
  held.get('near')!.seen = roomWithArch()
  const reached = (box: number[]) => {
    for (const h of held.values()) h.stale = false
    const t = untouched()
    touch(t, box)
    markReached(held, both, t, 1)
    return held.get('near')!.stale
  }
  assert.equal(reached(near(15)), true, 'seen through the arch, out of its box')
  assert.equal(reached(near(-8)), false, 'behind its wall, out of its box')
  assert.equal(reached(near(-4, 0, 12)), false, 'behind its wall, beside it')
})

test('until what it saw is read back, a capture’s reach grows to the box captures it meets', () => {
  const nearRoom = room('near', 0),
    farRoom = room('far', 10),
    away = room('away', 40)
  const all = [nearRoom, farRoom, away]
  const held = new Map<string, CaptureHeld>()
  lookAtCaptures(held, all, settings, 4)
  const t = untouched()
  touch(t, near(13))
  markReached(held, all, t, 1)
  assert.deepEqual(
    [...held].filter(([, h]) => h.stale).map(([id]) => id),
    ['near', 'far'],
    'in the far room, which the near one meets',
  )
})
