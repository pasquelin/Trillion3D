import { binaryTreeOf } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import {
  rayTriangleWithin,
  TRIANGLE_RAY_WORDS,
  triangleRay,
} from '../../../../math/src/geometry/rayTriangle.ts'
import { crossVector3 } from '../../../../math/src/vector/vector.ts'

/**
 * THE TREE A SURFACE IS QUERIED BY, on the page and at once: the binary tree of the ray tracing
 * file's build (`binaryTreeOf`, split at the cheapest cuts) over one tile's triangles, flat — each
 * node's box, its two children or its leaf's run, the triangles' corners in leaf order and their
 * rank in the tile —, walked by a ray (`rayHit`, the nearest triangle, either face, the
 * watertight test of `rayTriangle`) and by an oriented box (`boxOverlap`, the separating axes
 * of a triangle and a box). Cost: built once a tile, `O(n log n)`; a ray or a box visits the nodes
 * whose boxes it meets, on a stack as deep as the deepest tree walked (`walkStack`), whatever depth
 * the cuts give a tree.
 */
export interface BoxTree {
  /** Six floats a node: its low corner, then its high one. */
  readonly boxes: Float32Array
  /** Per node, its children, -1 for a leaf; its leaf's first slot and count. */
  readonly left: Int32Array
  readonly right: Int32Array
  readonly first: Int32Array
  readonly size: Int32Array
  /** Per slot, the rank of the item there: a triangle's in its tile, a copy's in its run. */
  readonly ranks: Uint32Array
  /** The most nodes a walk's stack holds: the levels below the root, and one. */
  readonly depth: number
}

/** A tile's tree, with its triangles' corners. */
export interface SurfaceTree extends BoxTree {
  /** Nine floats a slot: a triangle's corners, in leaf order. */
  readonly corners: Float32Array
}

/** Scratch of a walk: its stack (`walkStack`), and the ray's reciprocal. */
let stack = new Int32Array(64)
const inverse = new Float64Array(3)

/** The walks' stack, holding `tree`'s deepest walk: grown at the first walk of a tree deeper than
 *  any walked before, once, and never again for it. */
function walkStack(tree: BoxTree) {
  if (tree.depth > stack.length) stack = new Int32Array(tree.depth)
  return stack
}

/** The tree over the boxes of the triangles `indices` names in `positions`, split at the cheapest
 *  cuts (`binaryTreeOf`), flat; none for no triangle. */
export function boxTree(positions: Float32Array, indices: Uint32Array): BoxTree | null {
  const built = binaryTreeOf(positions, indices)
  if (!built) return null
  const { nodes, order } = built
  const boxes = new Float32Array(6 * nodes.length),
    left = new Int32Array(nodes.length).fill(-1),
    right = new Int32Array(nodes.length).fill(-1),
    first = new Int32Array(nodes.length),
    size = new Int32Array(nodes.length),
    level = new Int32Array(nodes.length)
  let depth = 1
  nodes.forEach((node, k) => {
    boxes.set(node.box, 6 * k)
    if (node.leaf) [first[k], size[k]] = [node.leaf.first, node.leaf.count]
    if (!node.children) return
    ;[left[k], right[k]] = node.children
    // A node's children are made after it: its level is known before theirs.
    level[left[k]] = level[right[k]] = level[k] + 1
    depth = Math.max(depth, level[k] + 2)
  })
  return { boxes, left, right, first, size, ranks: order, depth }
}

/** The tree over the triangles `indices` names in `positions`; none for no triangle. */
export function surfaceTree(positions: Float32Array, indices: Uint32Array): SurfaceTree | null {
  const tree = boxTree(positions, indices)
  if (!tree) return null
  const corners = new Float32Array(9 * tree.ranks.length)
  tree.ranks.forEach((triangle, slot) => {
    for (let c = 0; c < 3; c++)
      corners.set(
        positions.subarray(3 * indices[3 * triangle + c], 3 * indices[3 * triangle + c] + 3),
        9 * slot + 3 * c,
      )
  })
  return { ...tree, corners }
}

/** Scratch: the entry `rayEnters` found, read before its next call; the `t` of the nearest
 *  triangle `rayHit` found so far, the end its walk tests against. Numbers handed on through slots
 *  (docs/engine/rules-across-files.md, "No garbage in a frame"). */
const entered = new Float64Array(1)
export const nearest = new Float64Array(1)
/** Scratch: the range a triangle is tested within, from 0 to the best `t` (`rayTriangleWithin`),
 *  and the ray made ready for that test once a walk (`triangleRay`). */
const span = new Float64Array(2)
const sighted = new Float64Array(TRIANGLE_RAY_WORDS)

/** Whether the ray meets the box at word `b` of `boxes` (its low corner, then its high one) at a
 *  `t` in `[0, far[0])`, its entry into `entered`: the slabs of the three axes, an axis it runs
 *  along (`inv` not finite) held by its origin. */
export function rayEnters(
  boxes: ArrayLike<number>,
  b: number,
  o: ArrayLike<number>,
  inv: ArrayLike<number>,
  far: Float64Array,
) {
  let near = 0,
    end = far[0]
  for (let a = 0; a < 3; a++) {
    if (!Number.isFinite(inv[a])) {
      if (o[a] < boxes[b + a] || o[a] > boxes[b + 3 + a]) return false
      continue
    }
    const t0 = (boxes[b + a] - o[a]) * inv[a],
      t1 = (boxes[b + 3 + a] - o[a]) * inv[a]
    // The slab's near and far planes, whichever way the ray runs.
    const enter = t0 < t1 ? t0 : t1,
      leave = t0 < t1 ? t1 : t0
    if (enter > near) near = enter
    if (leave < end) end = leave
    if (near > end) return false
  }
  entered[0] = near
  return true
}

/** The nearest triangle of `tree` the ray `origin + t · direction` meets for `0 < t < far[0]`,
 *  either face: its slot (its rank in the tile at `ranks[slot]`), its `t` in `nearest`; -1 for
 *  none. */
export function rayHit(
  tree: SurfaceTree,
  origin: ArrayLike<number>,
  direction: ArrayLike<number>,
  far: Float64Array,
) {
  const { boxes, left, right, first, size, corners } = tree,
    walk = walkStack(tree)
  for (let a = 0; a < 3; a++) inverse[a] = 1 / direction[a]
  triangleRay(origin, direction, sighted)
  nearest[0] = far[0]
  let hit = -1,
    top = 0
  walk[top++] = 0
  while (top > 0) {
    const node = walk[--top]
    if (!rayEnters(boxes, 6 * node, origin, inverse, nearest)) continue
    if (left[node] < 0) {
      for (let slot = first[node]; slot < first[node] + size[node]; slot++) {
        span[1] = nearest[0]
        // Kept when nearer than the best: a NaN parameter never is.
        if (!rayTriangleWithin(sighted, corners, 9 * slot, span)) continue
        if (!(span[1] < nearest[0])) continue
        nearest[0] = span[1]
        hit = slot
      }
      continue
    }
    const l = rayEnters(boxes, 6 * left[node], origin, inverse, nearest) ? entered[0] : Infinity,
      r = rayEnters(boxes, 6 * right[node], origin, inverse, nearest) ? entered[0] : Infinity
    // The nearer child last, so that it is walked first.
    if (l < r) {
      walk[top++] = right[node]
      walk[top++] = left[node]
    } else {
      walk[top++] = left[node]
      walk[top++] = right[node]
    }
  }
  return hit
}

/** An oriented box in the world: its centre, its three unit axes, its half extents along them. */
export interface OrientedBox {
  readonly centre: ArrayLike<number>
  /** Nine numbers: the first axis, then the second, then the third. */
  readonly axes: ArrayLike<number>
  readonly half: ArrayLike<number>
}

/** Scratch: a triangle's corners in the box's frame, its edges and its normal, and the crosses of
 *  one edge with the box's three axes, three numbers each. */
const v = new Float64Array(9),
  edge = new Float64Array(9),
  normal = new Float64Array(3),
  crosses = new Float64Array(9)

/** Whether the axis at word `at` of `axis` separates the triangle whose corners in the box's frame
 *  are `v` from the box of half extents `half` centred there: their projections on it do not meet.
 *  The axis is read from its slot: no number handed to the call. */
function separated(half: ArrayLike<number>, axis: Float64Array, at: number) {
  const x = axis[at],
    y = axis[at + 1],
    z = axis[at + 2]
  const p0 = x * v[0] + y * v[1] + z * v[2],
    p1 = x * v[3] + y * v[4] + z * v[5],
    p2 = x * v[6] + y * v[7] + z * v[8]
  const r = half[0] * Math.abs(x) + half[1] * Math.abs(y) + half[2] * Math.abs(z)
  return Math.min(p0, p1, p2) > r || Math.max(p0, p1, p2) < -r
}

/** Whether the triangle whose corners in the box's frame are `v` meets the box of half extents
 *  `half` centred there: no separating axis among the box's three, the triangle's normal and the
 *  nine crosses of their edges (Akenine-Möller's test). */
function triangleMeets(half: ArrayLike<number>) {
  for (let a = 0; a < 3; a++) {
    const lo = Math.min(v[a], v[3 + a], v[6 + a]),
      hi = Math.max(v[a], v[3 + a], v[6 + a])
    if (lo > half[a] || hi < -half[a]) return false
  }
  for (let e = 0; e < 3; e++)
    for (let a = 0; a < 3; a++) edge[3 * e + a] = v[3 * ((e + 1) % 3) + a] - v[3 * e + a]
  crossVector3(normal, edge, edge, 0, 0, 3)
  if (separated(half, normal, 0)) return false
  for (let e = 0; e < 3; e++) {
    const x = edge[3 * e],
      y = edge[3 * e + 1],
      z = edge[3 * e + 2]
    // The box's x, y and z, each crossed with the edge.
    crosses[0] = 0
    crosses[1] = -z
    crosses[2] = y
    crosses[3] = z
    crosses[4] = 0
    crosses[5] = -x
    crosses[6] = -y
    crosses[7] = x
    crosses[8] = 0
    if (separated(half, crosses, 0) || separated(half, crosses, 3) || separated(half, crosses, 6))
      return false
  }
  return true
}

/** Corner `k` of the triangle at slot `slot` of `corners`, taken to the world by `toWorld` and
 *  then into the frame of `box`, written into `v`. */
function intoBox(
  corners: Float32Array,
  slot: number,
  k: number,
  toWorld: ArrayLike<number>,
  box: OrientedBox,
) {
  const at = 9 * slot + 3 * k,
    m = toWorld
  const x = corners[at],
    y = corners[at + 1],
    z = corners[at + 2]
  const dx = m[0] * x + m[4] * y + m[8] * z + m[12] - box.centre[0],
    dy = m[1] * x + m[5] * y + m[9] * z + m[13] - box.centre[1],
    dz = m[2] * x + m[6] * y + m[10] * z + m[14] - box.centre[2]
  const u = box.axes
  for (let a = 0; a < 3; a++) v[3 * k + a] = dx * u[3 * a] + dy * u[3 * a + 1] + dz * u[3 * a + 2]
}

/**
 * The rank in the tile of a triangle of `tree` the oriented box `box` meets, or -1: the nodes
 * whose boxes meet `cull` — a box in the tree's frame holding all of `box` — walked, each leaf's
 * triangles taken to the world by `toWorld` and tested against `box` there, exact whatever the
 * shear or the uneven scale that brings the tree into the world.
 */
export function boxOverlap(
  tree: SurfaceTree,
  cull: ArrayLike<number>,
  box: OrientedBox,
  toWorld: ArrayLike<number>,
) {
  const { boxes, left, right, first, size, corners, ranks } = tree,
    walk = walkStack(tree)
  let top = 0
  walk[top++] = 0
  while (top > 0) {
    const node = walk[--top],
      b = 6 * node
    let outside = false
    for (let a = 0; a < 3 && !outside; a++)
      outside = cull[3 + a] < boxes[b + a] || cull[a] > boxes[b + 3 + a]
    if (outside) continue
    if (left[node] >= 0) {
      walk[top++] = left[node]
      walk[top++] = right[node]
      continue
    }
    for (let slot = first[node]; slot < first[node] + size[node]; slot++) {
      for (let k = 0; k < 3; k++) intoBox(corners, slot, k, toWorld, box)
      if (triangleMeets(box.half)) return ranks[slot]
    }
  }
  return -1
}
