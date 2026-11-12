// The surface a page reads of a collision tile (`T3SF`, `physics_cook/surface.rs`) and the tree it
// is queried by at once: a ray meets the nearest triangle, either face, never past its reach; a box
// meets a triangle by the separating axes, one the triangle's box overlaps but its plane leaves
// clear included; a file of another magic, version or length is refused by name.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readSurface } from './surfaceFile.ts'
import { boxOverlap, rayHit, surfaceTree } from './surfaceTree.ts'
import { surfaceBytes } from './surface.fixture.ts'

/** Two quads of 2 × 2 m at y 0 and y 1, over x and z from -1 to 1: four triangles. */
const FLOORS = [
  ...[-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1],
  ...[-1, 1, -1, 1, 1, -1, 1, 1, 1, -1, 1, 1],
]
const FLOOR_TRIANGLES = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]

test('a surface reads back as written; another magic, version or length is refused', () => {
  const { positions, indices } = readSurface(surfaceBytes(FLOORS, FLOOR_TRIANGLES))
  assert.deepEqual([...positions], FLOORS)
  assert.deepEqual([...indices], FLOOR_TRIANGLES)
  const refused = { code: 'SURFACE_FORMAT' }
  assert.throws(() => readSurface(surfaceBytes(FLOORS, FLOOR_TRIANGLES, 2)), refused)
  assert.throws(() => readSurface(surfaceBytes(FLOORS, FLOOR_TRIANGLES).subarray(0, 40)), refused)
  assert.throws(() => readSurface(surfaceBytes(FLOORS, [0, 1, 9])), refused)
  const other = surfaceBytes(FLOORS, FLOOR_TRIANGLES)
  other[0] = 0
  assert.throws(() => readSurface(other), refused)
})

test('a ray meets the nearest triangle, either face, within its reach alone', () => {
  const tree = surfaceTree(new Float32Array(FLOORS), new Uint32Array(FLOOR_TRIANGLES))!
  const down = rayHit(tree, [0.2, 5, 0.3], [0, -1, 0], Infinity)!
  assert.equal(down.t, 4, 'the upper floor first')
  assert.ok(tree.ranks[down.slot] >= 2, 'one of the upper quad’s')
  const up = rayHit(tree, [0.2, -5, 0.3], [0, 1, 0], Infinity)!
  assert.equal(up.t, 5, 'the lower floor’s back face')
  assert.equal(rayHit(tree, [0.2, 5, 0.3], [0, -1, 0], 3.5), null, 'past its reach')
  assert.equal(rayHit(tree, [3, 5, 0], [0, -1, 0], Infinity), null, 'beside both')
  assert.equal(rayHit(tree, [0, 0.5, 0], [1, 0, 0], Infinity), null, 'along them, between')
  // One leaf of two triangles, the upper first: the lower, met farther, leaves the upper the hit.
  const leaf = surfaceTree(
    new Float32Array(FLOORS.slice(12, 21).concat(FLOORS.slice(0, 9))),
    new Uint32Array([0, 1, 2, 3, 4, 5]),
  )!
  assert.deepEqual(rayHit(leaf, [0.5, 5, -0.5], [0, -1, 0], Infinity), { t: 4, slot: 0 })
  assert.equal(leaf.ranks[0], 0, 'the upper one')
  assert.equal(surfaceTree(new Float32Array(0), new Uint32Array(0)), null)
})

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const AXES = [1, 0, 0, 0, 1, 0, 0, 0, 1]

test('a box meets a triangle by the separating axes, its plane’s included', () => {
  // One triangle, the plane x + y + z = 1, from (1,0,0) to (0,1,0) to (0,0,1).
  const tree = surfaceTree(
    new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
    new Uint32Array([0, 1, 2]),
  )!
  const box = (centre: number[], half: number, axes = AXES) => ({
    centre,
    axes,
    half: [half, half, half],
  })
  const meets = (b: ReturnType<typeof box>) =>
    boxOverlap(tree, [-10, -10, -10, 10, 10, 10], b, IDENTITY)
  assert.equal(meets(box([0.3, 0.3, 0.3], 0.1)), 0, 'about the plane')
  // At the origin, its corner (0.2, 0.2, 0.2) under the plane: the boxes overlap, the plane parts them.
  assert.equal(meets(box([0, 0, 0], 0.2)), -1, 'the plane between')
  assert.equal(meets(box([0, 0, 0], 0.34)), 0, 'its corner past the plane')
  // A box turned 45° about z, centred off the triangle's edge by a gap its turned side closes.
  const turn = Math.SQRT1_2
  const turned = [turn, turn, 0, -turn, turn, 0, 0, 0, 1]
  assert.equal(meets(box([0.8, 0.8, 0], 0.1, turned)), -1, 'beside the edge')
  assert.equal(meets(box([0.6, 0.6, 0], 0.15, turned)), 0, 'across the edge')
  // A box beside the hypotenuse of a flat triangle: its own axes and the triangle's normal overlap,
  // the cross of its z axis and that edge parts them.
  const flat = surfaceTree(
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    new Uint32Array([0, 1, 2]),
  )!
  const side = (centre: number) =>
    boxOverlap(flat, [-10, -10, -10, 10, 10, 10], box([centre, centre, 0], 0.15), IDENTITY)
  assert.equal(side(0.7), -1, 'its nearest corner past the edge')
  assert.equal(side(0.6), 0, 'its corner across it')
  // The tree is placed by `toWorld`: moved 5 along x, the box at the origin misses it.
  const moved = [...IDENTITY.slice(0, 12), 5, 0, 0, 1]
  assert.equal(boxOverlap(tree, [-10, -10, -10, 10, 10, 10], box([0.3, 0.3, 0.3], 0.1), moved), -1)
})
