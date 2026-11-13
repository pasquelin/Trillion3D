// The box a skin lies in under a palette holds its vertices no joint moves (`posedSkinBox`): the
// GPU's blend leaves a vertex whose weights total zero where it lies (`deformSkin`), in no joint's
// ball, so the posed balls' box alone misses it; a record that does not say where such vertices
// lie — one older than it — bounds nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PALETTE_FLOATS } from '../../../sdk-core/src/world/animation/skeleton.ts'
import { posedBallBox, posedSkinBox } from './posedBox.ts'

/** One joint carrying its rest ball 10 m along x, its linear part the identity. */
const palette = new Float32Array(PALETTE_FLOATS)
palette.set([1, 0, 0, 10, 0, 1, 0, 0, 0, 0, 1, 0])
/** Its rest ball, a metre round the origin. */
const joints = [0, 0, 0, 1]
/** A vertex of no weight, where it lies at rest, and the box of such vertices. */
const vertex = [0.5, 0.25, -3]
const still = [...vertex, ...vertex]

const holds = (box: Float32Array, p: number[]) =>
  p.every((x, a) => box[a] <= x && x <= box[a + 3])

test('the posed box of a skin holds the vertices no joint moves where they lie', () => {
  const balls = new Float32Array(6),
    skin = new Float32Array(6)
  assert.ok(posedBallBox(palette, 0, 1, joints, balls))
  assert.ok(!holds(balls, vertex), "the joints' box misses it")
  assert.ok(posedSkinBox(palette, 0, 1, { joints, still }, skin))
  assert.ok(holds(skin, vertex))
  assert.ok(holds(skin, [10, 0, 0]) && holds(skin, [11, 1, 1]), "and the joint's posed ball")
  // A skin whose every vertex has a weight: the joints' box alone.
  const weighed = new Float32Array(6)
  assert.ok(posedSkinBox(palette, 0, 1, { joints, still: [] }, weighed))
  assert.deepEqual(weighed, balls)
})

test('a record that does not say where its vertices of no weight lie bounds no posed skin', () => {
  const out = new Float32Array(6).fill(7)
  for (const reach of [
    { joints },
    { joints, still: [0, 0, 0, 1] },
    { joints, still: [0, 0, Number.NaN, 1, 1, 1] },
  ])
    assert.equal(posedSkinBox(palette, 0, 1, reach, out), false, JSON.stringify(reach))
  assert.deepEqual(out, new Float32Array(6).fill(7), 'out untouched')
})
