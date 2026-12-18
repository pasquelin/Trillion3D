// The surface a page reads of a collision tile (`T3SF`, `physics_cook/surface.rs`) and the tree it
// is queried by at once: a ray meets the nearest triangle, either face, never past its reach; a box
// meets a triangle by the separating axes, one the triangle's box overlaps but its plane leaves
// clear included; a file of another magic, version or length, or of a vertex that is not a finite
// number, is refused by name; a tree of any depth is walked whole.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readSurface } from './surfaceFile.ts'
import { boxOverlap, nearest, rayHit, surfaceTree, type SurfaceTree } from './surfaceTree.ts'
import { surfaceBytes } from './surface.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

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
  for (const value of [NaN, Infinity]) {
    const bytes = surfaceBytes([value, ...FLOORS.slice(1)], FLOOR_TRIANGLES)
    assert.throws(() => readSurface(bytes), refused, `${value}`)
  }
})

const IDENTITY = Array.from(IDENTITY_MATRIX4)
const AXES = [1, 0, 0, 0, 1, 0, 0, 0, 1]

/** A tree of `levels` nodes in a chain, each a leaf of one triangle beside the next node: triangle
 *  `k` across x at `levels + 1 - k`, the deepest the nearest to a ray from the origin along +x —
 *  every leaf the walk passes waits on its stack. */
function chain(levels: number): SurfaceTree {
  const nodes = 2 * levels + 1,
    triangles = levels + 1
  const boxes = new Float32Array(6 * nodes),
    left = new Int32Array(nodes).fill(-1),
    right = new Int32Array(nodes).fill(-1),
    first = new Int32Array(nodes),
    size = new Int32Array(nodes),
    corners = new Float32Array(9 * triangles)
  for (let k = 0; k < triangles; k++) {
    const x = levels + 1 - k,
      leaf = levels + k
    corners.set([x, -1, -1, x, 1, -1, x, 0, 1], 9 * k)
    boxes.set([x, -1, -1, x, 1, 1], 6 * leaf)
    ;[first[leaf], size[leaf]] = [k, 1]
    if (k === levels) continue
    boxes.set([1, -1, -1, x, 1, 1], 6 * k)
    ;[left[k], right[k]] = [leaf, k === levels - 1 ? leaf + 1 : k + 1]
  }
  const ranks = Uint32Array.from({ length: triangles }, (_, k) => k)
  return { boxes, left, right, first, size, ranks, corners, depth: levels + 1 }
}

test('a tree of any depth is walked whole: its walk holds every node it pushes', () => {
  const tree = chain(300)
  const slot = rayHit(tree, [0, 0, 0], [1, 0, 0], Float64Array.of(Infinity))
  assert.deepEqual([nearest[0], tree.ranks[slot]], [1, 300], 'the deepest, at x 1')
  const box = { centre: [1, 0, 0], axes: AXES, half: [0.1, 0.1, 0.1] }
  assert.equal(boxOverlap(tree, [0.9, -0.1, -0.1, 1.1, 0.1, 0.1], box, IDENTITY), 300)
})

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
