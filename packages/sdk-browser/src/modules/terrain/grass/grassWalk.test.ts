// What a frame of a terrain's grass walks: the components within an eye's reach for the nearest
// piece wanted, and a bounded part of the standing pieces to let go — 64 a frame, in laps begun when
// an eye moves —, never every piece; a still camera over grown grass walks nothing and allocates
// nothing, and a moving one allocates nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { leastHeapGrowth } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { createFrameBudget } from '../../../geometry/integration/frameBudget.ts'
import { bareTerrain } from '../terrainFrame.fixture.ts'
import { checkedGrass } from './grassOptions.ts'
import { createField, fieldFrame } from './grassField.ts'
import { shortGrass } from './grassField.fixture.ts'

/** 256 components of 16 m, painted, seen from 1 m above `eye`: one piece each, its copies drawn
 *  up to `end` metres; `frame(x)` one frame of a budget of one piece of work, its eye moved to `x`
 *  along x where one is given. Nothing in the frame reads a clock that moves. */
function meadow(end: number, eye: [number, number, number]) {
  const {
    terrain,
    frame: look,
    state,
  } = bareTerrain({
    components: [16, 16],
    grain: 16,
    layers: [{ name: 'grass' }],
  })
  terrain.writeWeights(0, { x: 0, z: 0, width: 257, depth: 257 }, new Array(257 * 257).fill(1))
  look(eye)
  const grass = checkedGrass(
    { layer: 0, varieties: [{ ...shortGrass(), endCullDistance: end }] },
    terrain.layers,
  )
  const node = new Group(),
    field = createField(state, grass, 1, node, { drawn: () => true, leftOut: () => {} })
  const clock = createFrameBudget(0, { now: () => 0 })
  const frame = (x?: number) => {
    if (x !== undefined) {
      state.views[2] = x
      state.worked++
    }
    clock.open()
    clock.pause()
    return fieldFrame(field, clock)
  }
  /** Every piece within reach grown, in a budget of no end. */
  const grow = () => {
    const wide = createFrameBudget(Infinity)
    wide.open()
    wide.pause()
    fieldFrame(field, wide)
  }
  return { field, node, frame, grow }
}

test('a search walks the components within an eye’s reach alone, each once', () => {
  // The grass reaches 13 m (its band past a 10 m end): four components of 256 seen from above the
  // first — by two views at one eye, whose reaches cover the same four.
  const { field, frame } = meadow(10, [8, 1, 8])
  assert.equal(field.pieces.length, 256)
  const { terrain } = field,
    twice = new Float64Array(10)
  twice.set(terrain.views.subarray(0, 5))
  twice.set(terrain.views.subarray(0, 5), 5)
  terrain.views = twice
  terrain.viewCount = 2
  // Each look at a piece counted: its copies, read by every test of it.
  let looks = 0
  for (const piece of field.pieces) {
    let grown = piece.grown
    Object.defineProperty(piece, 'grown', {
      get: () => (looks++, grown),
      set: (value) => void (grown = value),
    })
  }
  frame()
  assert.ok(looks > 0 && looks <= 4, `the pieces within reach alone, each once: ${looks}`)
})

test('the standing pieces are let go 64 a frame, in a lap an eye’s move begins, never all at once', () => {
  const { node, frame, grow } = meadow(200, [128, 1, 128])
  grow()
  assert.equal(node.children.length, 256, 'every piece within 260 m')
  // Every eye far past every band: a lap of the 256, 64 a frame.
  const left: boolean[] = [],
    standing: number[] = []
  left.push(frame(100_000))
  standing.push(node.children.length)
  while (left.at(-1)) {
    left.push(frame())
    standing.push(node.children.length)
  }
  assert.deepEqual(standing, [192, 128, 64, 0, 0])
  assert.deepEqual(left, [true, true, true, true, false], 'the lap ended, nothing left')
})

test('a still camera over grown grass walks nothing and allocates nothing; a moving one allocates nothing', () => {
  const { field, frame, grow } = meadow(200, [128, 1, 128])
  grow()
  assert.equal(frame(), false)
  const { search, cursor } = field
  const still = leastHeapGrowth(() => void frame())
  assert.ok(still < 50_000, `${still} bytes over ten thousand still frames`)
  assert.deepEqual([field.search, field.cursor, field.laps], [search, cursor, 0], 'nothing walked')
  // An eye going to and fro within every band: each frame a lap's part and a search, nothing let go
  // nor grown.
  let to = 0
  const moving = leastHeapGrowth(() => void frame(128 + (to ^= 1)))
  assert.ok(moving < 50_000, `${moving} bytes over ten thousand moving frames`)
  assert.equal(field.standing.length, 256)
  assert.ok(field.search > search, 'searched while it moved')
})
