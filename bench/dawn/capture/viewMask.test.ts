// The pixels each instanced mesh drew, by the geometry alone (#1598): a box's silhouette is the
// hull of its corners, the nearer box wins a sample, a box enclosing another at its centre wins it,
// a box behind the eye is none, and each mesh's colours are summed apart from the rest's.
// Mutants, each red here: the first box to fill a sample keeps it (`fillHull` without its depth
// test); a box behind the eye still filled (`boxSilhouette` without its `w` refusal); the rest
// counted as the first mesh (`ownedColours`); the hull's end points kept twice (`convexHull`
// without its `pop`).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  boxSilhouette,
  convexHull,
  ownedColours,
  ownerGrid,
  type InstancedShot,
  type OwnerGrid,
} from './viewMask.ts'

/** An eye at the origin looking down −z: clip (x, y, 0, −z), column-major. */
const EYE = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0, 0])
const IDENTITY = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])

/** A mesh of boxes of half side `half`, one at each of `centres`. */
const boxes = (half: number, centres: [number, number, number][]): InstancedShot => ({
  world: IDENTITY,
  matrices: Float32Array.from(
    centres.flatMap(([x, y, z]) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]),
  ),
  count: centres.length,
  min: [-half, -half, -half],
  max: [half, half, half],
})

test("a box's silhouette is the hull of its corners; an inner point is none of it", () => {
  const square: [number, number][] = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ]
  const hull = convexHull([...square, [2, 2], [1, 3]])
  assert.equal(hull.length, 4)
  assert.deepEqual(hull.map((p) => p.join(',')).sort(), square.map((p) => p.join(',')).sort())
})

test('the nearer box wins a sample: one enclosing another at its centre, never the ground', () => {
  // Grey boxes at the centre and 2 m to the right, 5 m ahead; a lit one around the first, a touch
  // larger, drawn after them.
  const grey = boxes(0.5, [
    [0, 0, -5],
    [2, 0, -5],
  ])
  const lit = boxes(0.54, [[0, 0, -5]])
  const grid = ownerGrid([grey, lit], EYE, 100, 100, 1)
  const at = (x: number, y: number) => grid.owner[y * grid.columns + x]
  assert.equal(at(50, 50), 1, 'the lit box, nearer, over the grey one inside it')
  assert.equal(at(70, 50), 0, 'the grey box alone')
  assert.equal(at(5, 5), -1, 'no box: the rest')
  // The lit box's rim, past the grey one inside it, at a finer image.
  const rim = 500 * 1000 + 441
  assert.equal(ownerGrid([grey, lit], EYE, 1000, 1000, 1).owner[rim], 1)
  assert.equal(ownerGrid([grey], EYE, 1000, 1000, 1).owner[rim], -1)
  // Drawn in the other order, the nearer still wins.
  assert.equal(ownerGrid([lit, grey], EYE, 100, 100, 1).owner[50 * 100 + 50], 0)
  // A grid sampled every other pixel reads the same boxes at its samples.
  const coarse = ownerGrid([grey, lit], EYE, 100, 100, 2)
  assert.deepEqual([coarse.columns, coarse.rows], [50, 50])
  assert.equal(coarse.owner[25 * 50 + 25], 1)
  assert.equal(coarse.owner[25 * 50 + 35], 0)
})

test('a box with a corner behind the eye is no silhouette', () => {
  assert.equal(boxSilhouette(EYE, [-0.5, -0.5, 4.5], [0.5, 0.5, 5.5], 100, 100), null)
  assert.equal(boxSilhouette(EYE, [-0.5, -0.5, -0.5], [0.5, 0.5, 0.5], 100, 100), null)
  const ahead = boxSilhouette(EYE, [-0.5, -0.5, -5.5], [0.5, 0.5, -4.5], 100, 100)
  assert.equal(ahead?.near, 4.5)
})

test("each mesh's samples are summed apart from the rest's, full red counted", () => {
  const grid: OwnerGrid = {
    ...{ width: 4, height: 1, stride: 1, columns: 4, rows: 1 },
    owner: Int32Array.from([0, 0, 1, -1]),
    depth: new Float32Array(4),
  }
  const rgba = Uint8Array.from([
    ...[255, 0, 255, 255],
    ...[100, 0, 255, 255],
    ...[10, 20, 30, 255],
    ...[0, 0, 200, 255],
  ])
  const [first, second, rest] = ownedColours(grid, rgba, 2)
  assert.deepEqual(first, { samples: 2, rgb: [177.5, 0, 255], full: 0.5 })
  assert.deepEqual(second, { samples: 1, rgb: [10, 20, 30], full: 0 })
  assert.deepEqual(rest, { samples: 1, rgb: [0, 0, 200], full: 0 })
  const none = ownedColours({ ...grid, owner: Int32Array.from([-1, -1, -1, -1]) }, rgba, 1)
  assert.deepEqual(none[0], { samples: 0, rgb: null, full: 0 })
})
