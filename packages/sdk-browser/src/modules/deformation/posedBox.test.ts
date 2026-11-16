// The box a skin's vertices lie in under a palette (`posedBox.ts`), against the GPU's own blend
// (`deformSkin`, `deformWgsl.ts`) run in single precision: random joints — rotations, scales,
// shears, translations —, random vertices weighed by one to four of them, each joint's rest ball the
// smallest round its vertices, as the compiler measures it. Every skinned vertex of either pose
// lies in the box of its pose, and in the join of the two.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PALETTE_FLOATS } from '../../../../sdk-core/src/world/animation/engine.ts'
import { mulberry32, type Random } from '../../../../math/src/sequence/random.ts'
import { f32Up } from '../../../../math/src/float/bits.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { joinBox, posedBallBox } from './posedBox.ts'

const f = Math.fround
const span = (random: Random, a: number, b: number) => a + (b - a) * random()

/** A palette of `joints` random joints, each row its three linear terms then its translation. */
function randomPalette(random: Random, joints: number) {
  const palette = new Float32Array(joints * PALETTE_FLOATS)
  for (let j = 0; j < joints; j++)
    for (let k = 0; k < 12; k++)
      palette[j * PALETTE_FLOATS + k] = k % 4 === 3 ? span(random, -50, 50) : span(random, -2, 2)
  return palette
}

/** A skin: vertices, the joints and weights of each, and each joint's rest ball round its vertices. */
function randomSkin(random: Random, joints: number, count: number) {
  const vertices: number[][] = [],
    influences: { joint: number; weight: number }[][] = []
  const members: number[][][] = Array.from({ length: joints }, () => [])
  for (let n = 0; n < count; n++) {
    const v = [0, 1, 2].map(() => f(span(random, -3, 3)))
    const named = 1 + Math.floor(random() * 4)
    // A weight of zero names a joint the blend skips, and its ball holds not the vertex; the first
    // weight is never one — every vertex weighs something, as a skin's do (`posedBox.ts`).
    const own = Array.from({ length: named }, (_, k) => ({
      joint: Math.floor(random() * joints),
      weight: f(k > 0 && random() < 0.1 ? 0 : 0.05 + random()),
    }))
    for (const { joint, weight } of own) if (weight > 0) members[joint].push(v)
    vertices.push(v)
    influences.push(own)
  }
  const reach = new Float32Array(joints * 4)
  members.forEach((held, j) => {
    if (!held.length) return void reach.set([f(span(random, -3, 3)), 0, 0, 0], j * 4)
    const lo = [0, 1, 2].map((a) => minOf(held.map((v) => v[a])))
    const hi = [0, 1, 2].map((a) => maxOf(held.map((v) => v[a])))
    const c = lo.map((l, a) => f((l + hi[a]) / 2))
    const r = maxOf(held.map((v) => length3(v[0] - c[0], v[1] - c[1], v[2] - c[2])))
    reach.set([c[0], c[1], c[2], f32Up(r * (1 + 2 ** -20))], j * 4)
  })
  return { vertices, influences, reach }
}

/** The GPU's blend of a vertex (`deformSkin`), one single-precision rounding an operation. */
function skinned(palette: Float32Array, v: number[], own: { joint: number; weight: number }[]) {
  let x = 0,
    y = 0,
    z = 0,
    total = 0
  for (const { joint, weight } of own) {
    total = f(total + weight)
    if (weight === 0) continue
    const m = joint * PALETTE_FLOATS
    const term = (o: number, a: number) => f(v[a] * palette[m + o + a])
    const dot = (o: number) => f(f(f(term(o, 0) + term(o, 1)) + term(o, 2)) + palette[m + o + 3])
    x = f(x + f(weight * dot(0)))
    y = f(y + f(weight * dot(4)))
    z = f(z + f(weight * dot(8)))
  }
  return total > 0 ? [f(x / total), f(y / total), f(z / total)] : v
}

const inside = (box: Float32Array, p: number[]) =>
  p.every((value, a) => value >= box[a] && value <= box[a + 3])

test('every vertex a palette skins lies in the box of its joints’ posed balls, both poses in their join', () => {
  const random = mulberry32(1598)
  for (let round = 0; round < 40; round++) {
    const joints = 1 + Math.floor(random() * 12)
    const skin = randomSkin(random, joints, 120)
    const before = randomPalette(random, joints),
      now = randomPalette(random, joints)
    const boxes = new Float32Array(12)
    assert.ok(posedBallBox(before, 0, joints, skin.reach, boxes, 0), `round ${round}: before`)
    assert.ok(posedBallBox(now, 0, joints, skin.reach, boxes, 6), `round ${round}: now`)
    const joined = boxes.slice(6, 12)
    joinBox(joined, 0, boxes, 0)
    skin.vertices.forEach((v, n) => {
      const was = skinned(before, v, skin.influences[n]),
        is = skinned(now, v, skin.influences[n])
      assert.ok(inside(boxes.subarray(0, 6), was), `round ${round}, vertex ${n}: before`)
      assert.ok(inside(boxes.subarray(6, 12), is), `round ${round}, vertex ${n}: now`)
      assert.ok(inside(joined, was) && inside(joined, is), `round ${round}, vertex ${n}: joined`)
    })
  }
})

test('a palette with no ball, or one that is not finite, bounds nothing', () => {
  const out = new Float32Array(6).fill(7)
  const palette = new Float32Array(2 * PALETTE_FLOATS)
  assert.equal(posedBallBox(palette, 0, 2, new Float32Array(0), out), false, 'no ball')
  assert.equal(posedBallBox(palette, 0, 0, new Float32Array(8), out), false, 'no joint')
  palette[3] = Infinity
  assert.equal(posedBallBox(palette, 0, 2, new Float32Array(8), out), false, 'not finite')
  assert.deepEqual([...out], [7, 7, 7, 7, 7, 7], 'untouched')
})

test('joints past the highest one that weighs a vertex move none: the box is the balls’ alone', () => {
  const palette = new Float32Array(2 * PALETTE_FLOATS)
  // Joint 0 the identity; joint 1, past the balls, carries everything far away.
  palette.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], 0)
  palette.set([1, 0, 0, 1e6, 0, 1, 0, 1e6, 0, 0, 1, 1e6], PALETTE_FLOATS)
  const out = new Float32Array(6)
  assert.ok(posedBallBox(palette, 0, 2, new Float32Array([0, 0, 0, 1]), out))
  // Joint 0's unit ball, its radius by the identity's Frobenius norm, √3: nothing of joint 1.
  const rounded = [...out].map((value) => Math.round(value * 1000))
  assert.deepEqual(rounded, [-1732, -1732, -1732, 1732, 1732, 1732])
})
