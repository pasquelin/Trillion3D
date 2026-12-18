// A capture is asked again where a change may show in its cube, read back from the distances it saw
// (`seen.ts`): an object in the room beyond an arch, outside the capture's box, reaches it through
// the arch; one behind a wall it sees reaches it not, nor one beside the arch behind the wall; one in
// its own box reaches it even hidden from its point (its shadow, its light). Until what it saw is read
// back, its reach grown to the box captures it meets stands in (`reach.ts`), and what changed while
// it was drawn is looked at again with the sight that lands (`sightLanded`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { CUBE_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import { resolveCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import { faceViewCamera } from '../sky/skyLight/engine.ts'
import {
  beginDrawing,
  captureKey,
  cubeMade,
  drawingRefused,
  lookAtCaptures,
  markReached,
  sightLanded,
  type CaptureHeld,
} from './schedule.ts'
import { touch, untouched } from './reach.ts'
import { SEEN_SIDE, SEEN_UNKNOWN, blockDirection, seenFromFolded, seesBox } from './seen.ts'

const BLOCKS = 6 * SEEN_SIDE * SEEN_SIDE

/** The block `x`, `y` of face `face`. */
const block = (face: number, x: number, y: number) => (face * SEEN_SIDE + y) * SEEN_SIDE + x

/** A sight from the origin: `far` metres everywhere, `arch` metres through the middle of the +X face
 *  (the cube's first, the scene's +X too). */
function sight(far = 5, arch = 20) {
  const folded = new Float32Array(BLOCKS).fill(far)
  for (let y = 6; y < 10; y++) for (let x = 6; x < 10; x++) folded[block(0, x, y)] = arch
  return { eye: [0, 0, 0], far: seenFromFolded(folded)! }
}

/** A box of a metre around `x`, `y`, `z`. */
const near = (x: number, y = 0, z = 0) => [x - 0.5, y - 0.5, z - 0.5, x + 0.5, y + 0.5, z + 0.5]

test('a box seen through the arch may show in the cube; behind a wall, or beside the arch, it does not', () => {
  const seen = sight()
  assert.equal(seesBox(seen, near(15), 0), true, 'through the arch')
  assert.equal(seesBox(seen, near(4), 0), true, 'in the room, before its wall')
  assert.equal(seesBox(seen, near(-8), 0), false, 'behind the wall')
  assert.equal(seesBox(seen, near(15, 12), 0), false, 'beside the arch, behind the wall')
  assert.equal(seesBox(seen, near(0, 0, 0), 0), true, 'about the eye')
})

test('a block with no depth is as far as can be; a cube with no depth at all says nothing', () => {
  const folded = new Float32Array(BLOCKS).fill(5)
  folded[0] = SEEN_UNKNOWN
  assert.equal(seenFromFolded(folded)![0], Infinity)
  assert.equal(seenFromFolded(folded)![1], 5)
  assert.equal(seenFromFolded(new Float32Array(BLOCKS).fill(SEEN_UNKNOWN)), undefined)
})

test('each block looks where the camera that drew its face looked, on all six faces', () => {
  for (let face = 0; face < 6; face++) {
    const m = faceViewCamera(face, [0, 0, 0], 0.05).matrix.elements
    const right = [m[0], m[1], m[2]],
      up = [m[4], m[5], m[6]],
      forward = [-m[8], -m[9], -m[10]]
    for (const [x, y] of [
      [0, 0],
      [15, 0],
      [3, 12],
      [15, 15],
    ]) {
      // The copy reads the camera's image at (1 − s, t) across and down (`copyCaptureFaceMain`).
      const s = ((x + 0.5) / SEEN_SIDE) * 2 - 1,
        t = ((y + 0.5) / SEEN_SIDE) * 2 - 1
      const seenBy = [0, 1, 2].map((k) => forward[k] - s * right[k] - t * up[k])
      const length = Math.hypot(...seenBy)
      const d = blockDirection(block(face, x, y))
      const along = (d[0] * seenBy[0] + d[1] * seenBy[1] + d[2] * seenBy[2]) / length
      assert.ok(along > 0.9999, `face ${face}, block ${x}, ${y}: ${along}`)
    }
  }
})

test('a box on the corner of four blocks, a point, is seen by them', () => {
  const folded = new Float32Array(BLOCKS).fill(1)
  for (const [x, y] of [
    [7, 7],
    [8, 7],
    [7, 8],
    [8, 8],
  ])
    folded[block(0, x, y)] = 20
  const seen = { eye: [0, 0, 0], far: seenFromFolded(folded)! }
  assert.equal(seesBox(seen, [10, 0, 0, 10, 0, 0], 0), true)
})

const settings = resolveSettings(CUBE_CAPTURE_RULES, {})
/** A box capture of half extents 5 m about `x` on the x axis. */
const room = (id: string, x: number) =>
  resolveCubeCapture({
    id,
    shape: 'box',
    matrix: [5, 0, 0, 0, 0, 5, 0, 0, 0, 0, 5, 0, x, 0, 0, 1],
  })

/** The near room, made, and the far one beside it. */
function rooms() {
  const nearRoom = room('near', 0),
    farRoom = room('far', 20)
  const both = [nearRoom, farRoom]
  const held = new Map<string, CaptureHeld>()
  lookAtCaptures(held, both, settings, 4)
  for (const [id, h] of held) {
    h.key = captureKey(id === 'near' ? nearRoom : farRoom, settings)
    h.done = true
  }
  const at = held.get('near')!
  /** Whether a change in `box` asks the near room again. */
  const reached = (box: number[] | undefined, look = 1) => {
    at.stale = false
    const t = untouched()
    touch(t, box)
    markReached(held, both, t, look)
    return at.stale
  }
  return { held, both, at, reached, nearRoom }
}

test('a painting in the far room reaches the near capture that sees it through the arch, not behind a wall', () => {
  const { at, reached } = rooms()
  at.seen = sight()
  assert.equal(reached(near(15)), true, 'seen through the arch, out of its box')
  assert.equal(reached(near(-8)), false, 'behind its wall, out of its box')
  assert.equal(reached(near(-4, 0, 12)), false, 'behind its wall, beside it')
})

test('a chair in the capture’s box hidden behind a column still reaches it: its shadow and light do', () => {
  const { at, reached } = rooms()
  // A column a metre off along the scene's up — the cube's +Z face — hides all of it.
  const folded = new Float32Array(BLOCKS).fill(5)
  folded.fill(1, 4 * SEEN_SIDE * SEEN_SIDE, 5 * SEEN_SIDE * SEEN_SIDE)
  at.seen = { eye: [0, 0, 0], far: seenFromFolded(folded)! }
  assert.equal(reached(near(0, 3)), true)
})

test('a bound that is no finite number touches the whole world', () => {
  const { at, reached } = rooms()
  at.seen = sight()
  assert.equal(reached([-Infinity, 0, 0, Infinity, 1, 1]), true)
  assert.equal(reached([NaN, 0, 0, 1, 1, 1]), true)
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

test('a change while the capture is drawn is looked at again with the sight that lands', () => {
  const { at, reached, nearRoom, both } = rooms()
  // A door 3 m off fills the arch.
  at.seen = sight(5, 3)
  // The door is hidden: the capture is drawn again; meanwhile a lamp behind the doorway goes out.
  beginDrawing(at)
  assert.equal(reached(near(6), 2), false, 'behind the door the old sight saw')
  at.stale = false
  sightLanded(at, sight(5, 20), 3, nearRoom, both)
  assert.equal(at.stale, true, 'the new sight sees through the doorway: drawn again')
  sightLanded(at, sight(5, 20), 4, nearRoom, both)
  at.stale = false
  sightLanded(at, sight(5, 20), 5, nearRoom, both)
  assert.equal(at.stale, false, 'nothing changed since: at rest')
})

test('a sight that lands after the next drawing began leaves that drawing’s changes to its own sight', () => {
  const { held, at, nearRoom, both } = rooms()
  at.seen = sight(5, 3)
  const first = beginDrawing(at)
  const second = beginDrawing(at)
  // Behind the door the first drawing saw, in the doorway the second will see through.
  const t = untouched()
  touch(t, near(6))
  markReached(held, both, t, 2)
  at.stale = false
  sightLanded(at, sight(5, 3), 3, nearRoom, both, first.drawing)
  assert.equal(at.stale, false, 'the first drawing’s sight sees not behind the door')
  sightLanded(at, sight(5, 20), 4, nearRoom, both, second.drawing)
  assert.equal(at.stale, true, 'the second drawing’s change, by its own sight')
})

test('a drawing refused for good after the next began leaves the changes of the drawing before to the reach', () => {
  const { at, nearRoom, both, held } = rooms()
  at.seen = sight(5, 20)
  const first = beginDrawing(at)
  const t = untouched()
  touch(t, near(15))
  markReached(held, both, t, 2)
  at.stale = false
  // The next drawing begins before the first's sight landed, and is refused for good.
  const second = beginDrawing(at)
  drawingRefused(at, 3, nearRoom, both, second.drawing)
  assert.equal(at.stale, true, 'the first drawing’s change, through the arch')
  at.stale = false
  sightLanded(at, sight(5, 20), 4, nearRoom, both, first.drawing)
  assert.equal(at.stale, false, 'the late sight asks nothing')
  assert.equal(at.unseen, undefined, 'and keeps no change')
  assert.equal(at.carried, undefined)
})

test('a change in the middle of a drawing asks exactly one drawing more, not two', () => {
  const { at, nearRoom, both, held } = rooms()
  at.seen = sight(5, 20)
  const first = beginDrawing(at, 1)
  const t = untouched()
  touch(t, near(15))
  markReached(held, both, t, 2)
  // The first is made, still stale: the change came after it began.
  cubeMade(at, first)
  assert.equal(at.stale, true)
  // The next begins before the first's sight landed, and draws the change.
  const second = beginDrawing(at, 2)
  sightLanded(at, sight(5, 20), 3, nearRoom, both, first.drawing)
  cubeMade(at, second)
  assert.equal(at.stale, false, 'the second drew it')
  sightLanded(at, sight(5, 20), 4, nearRoom, both, second.drawing)
  assert.equal(at.stale, false, 'its sight asks no third drawing')
})
