// A BLEND SPACE'S WEIGHTS: how much each of its clips counts at a reading of its parameters —
// Unreal's `FBlendSpaceData`. Along one parameter, the two samples around the reading, linearly
// (`GetSamples1D`); along two, the triangle of a Delaunay triangulation of the samples holding the
// reading, by its barycentric coordinates, and outside them the nearest point of their hull
// (`GetSamples2D`). Both read the samples in their box made unit, as Unreal normalises its axes.
// The triangulation is made once; a reading makes nothing.
import { maxOf, minOf } from '../../../../../math/src/sequence/lists.ts'

/** A sample's place: along x, and along y in two dimensions. */
export type BlendPoint = { readonly x: number; readonly y?: number }

/** What a blend space reads its weights by, made once (`blendSpaceOf`). */
export type BlendSpaceRun = {
  /** The samples' places, the box made unit: x then y, two numbers a sample. */
  readonly at: Float64Array
  /** The box: its low corner and its size along each axis (1 where flat). */
  readonly low: readonly [number, number]
  readonly size: readonly [number, number]
  /** Its triangles, three sample ranks each; empty in one dimension or along a line. */
  readonly triangles: Int32Array
  /** The edges of the hull, two ranks each, or the segments of a line, in order along it. */
  readonly edges: Int32Array
  /** The triangle the last reading fell in, where the next looks first. */
  last: number
}

const EPSILON = 1e-9

/** The run of a blend space whose samples stand at `points`; `two` when it reads two parameters.
 *  Two samples at one place are refused (`RangeError`), as Unreal refuses one too close. */
export function blendSpaceOf(points: readonly BlendPoint[], two: boolean): BlendSpaceRun {
  const n = points.length
  if (n === 0) throw new RangeError('A blend space holds at least one sample.')
  const raw = points.map((p) => [p.x, two ? (p.y ?? 0) : 0])
  const low: [number, number] = [0, 0],
    size: [number, number] = [1, 1]
  for (const axis of [0, 1]) {
    const values = raw.map((p) => p[axis])
    low[axis] = minOf(values)
    size[axis] = maxOf(values) - low[axis] || 1
  }
  const at = new Float64Array(2 * n)
  raw.forEach((p, i) => {
    at[2 * i] = (p[0] - low[0]) / size[0]
    at[2 * i + 1] = (p[1] - low[1]) / size[1]
  })
  for (let i = 0; i < n; i++)
    for (let j = 0; j < i; j++)
      if (at[2 * i] === at[2 * j] && at[2 * i + 1] === at[2 * j + 1])
        throw new RangeError(`Two samples of a blend space stand at one place: ${i} and ${j}.`)
  const triangles = two && n >= 3 ? delaunay(at, n) : new Int32Array(0)
  const edges = triangles.length ? hullEdges(triangles) : lineSegments(at, n)
  return { at, low, size, triangles, edges, last: 0 }
}

/** Whether `p` lies inside the circle through `a`, `b` and `c`, whichever way the triangle turns. */
function inCircle(at: Float64Array, a: number, b: number, c: number, px: number, py: number) {
  const ax = at[2 * a] - px,
    ay = at[2 * a + 1] - py,
    bx = at[2 * b] - px,
    by = at[2 * b + 1] - py,
    cx = at[2 * c] - px,
    cy = at[2 * c + 1] - py
  const det =
    (ax * ax + ay * ay) * (bx * cy - cx * by) -
    (bx * bx + by * by) * (ax * cy - cx * ay) +
    (cx * cx + cy * cy) * (ax * by - bx * ay)
  return det * Math.sign(area(at, a, b, c)) > EPSILON
}

/** Twice the signed area of `a b c`: positive counter-clockwise. */
function area(at: Float64Array, a: number, b: number, c: number) {
  return (
    (at[2 * b] - at[2 * a]) * (at[2 * c + 1] - at[2 * a + 1]) -
    (at[2 * c] - at[2 * a]) * (at[2 * b + 1] - at[2 * a + 1])
  )
}

/** The Delaunay triangles of the `n` unit-box points of `at` (Bowyer–Watson, inside a triangle
 *  far around them, dropped at the end), each counter-clockwise; none when they stand on a line. */
function delaunay(points: Float64Array, n: number): Int32Array {
  const at = new Float64Array(2 * n + 6)
  at.set(points)
  at.set([-100, -100, 100, -100, 0, 100], 2 * n)
  let triangles: number[][] = [[n, n + 1, n + 2]]
  for (let p = 0; p < n; p++) {
    const px = at[2 * p],
      py = at[2 * p + 1]
    const bad = triangles.filter(([a, b, c]) => inCircle(at, a, b, c, px, py))
    const edges = bad.flatMap(([a, b, c]): [number, number][] => [
      [a, b],
      [b, c],
      [c, a],
    ])
    // An edge two bad triangles share is inside the hole; the others bound it.
    const boundary = edges.filter(
      ([u, v]) =>
        edges.filter(([s, t]) => (s === u && t === v) || (s === v && t === u)).length === 1,
    )
    triangles = triangles.filter((t) => !bad.includes(t))
    for (const [u, v] of boundary) triangles.push([u, v, p])
  }
  const kept = triangles.filter(
    ([a, b, c]) => a < n && b < n && c < n && Math.abs(area(at, a, b, c)) > EPSILON,
  )
  return Int32Array.from(
    kept.flatMap(([a, b, c]) => (area(at, a, b, c) > 0 ? [a, b, c] : [a, c, b])),
  )
}

/** The edges of `triangles` no two of them share: the hull's, two ranks each. */
function hullEdges(triangles: Int32Array): Int32Array {
  const count = new Map<string, [number, number, number]>()
  for (let t = 0; t < triangles.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const u = triangles[t + k],
        v = triangles[t + ((k + 1) % 3)],
        key = u < v ? `${u} ${v}` : `${v} ${u}`
      const seen = count.get(key)
      if (seen) seen[2]++
      else count.set(key, [u, v, 1])
    }
  return Int32Array.from(
    [...count.values()].filter(([, , c]) => c === 1).flatMap(([u, v]) => [u, v]),
  )
}

/** The `n` points of `at` on one line (one parameter, or two read along a line): sorted along the
 *  line from the first point to the farthest from it, the segments between neighbours. */
function lineSegments(at: Float64Array, n: number): Int32Array {
  let far = 0
  for (let i = 1; i < n; i++) if (distance2(at, 0, i) > distance2(at, 0, far)) far = i
  const along = (i: number) =>
    (at[2 * i] - at[0]) * (at[2 * far] - at[0]) +
    (at[2 * i + 1] - at[1]) * (at[2 * far + 1] - at[1])
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => along(a) - along(b))
  if (n === 1) return Int32Array.from([0, 0])
  return Int32Array.from(order.slice(1).flatMap((v, k) => [order[k], v]))
}

const distance2 = (at: Float64Array, a: number, b: number) =>
  (at[2 * a] - at[2 * b]) ** 2 + (at[2 * a + 1] - at[2 * b + 1]) ** 2

/**
 * Writes into `weights` (one per sample, summing to 1) how much each sample counts at the reading
 * of the parameters, `values[x]` and `values[y]` (0 for a rank below 0): inside a triangle by its
 * barycentric coordinates, else on the nearest point of the hull's edges (or of the line's
 * segments) between its two ends. The reading is passed by its ranks: a number a call is handed
 * is boxed each update.
 */
export function blendWeights(
  run: BlendSpaceRun,
  values: ArrayLike<number>,
  x: number,
  y: number,
  weights: Float64Array,
) {
  weights.fill(0)
  const px = ((x >= 0 ? values[x] : 0) - run.low[0]) / run.size[0],
    py = ((y >= 0 ? values[y] : 0) - run.low[1]) / run.size[1]
  reading[0] = px
  reading[1] = py
  if (inTriangle(run, weights)) return weights
  const { at, edges } = run
  let best = Infinity,
    bestEdge = 0,
    bestT = 0
  for (let e = 0; e < edges.length; e += 2) {
    const a = edges[e],
      b = edges[e + 1],
      dx = at[2 * b] - at[2 * a],
      dy = at[2 * b + 1] - at[2 * a + 1],
      length2 = dx * dx + dy * dy
    // `saturate`'s expression (`handOver.ts`).
    /* eslint-disable no-restricted-syntax -- no call on a frame's path (handOver.ts) */
    const t =
      length2 > 0
        ? Math.min(1, Math.max(0, ((px - at[2 * a]) * dx + (py - at[2 * a + 1]) * dy) / length2))
        : 0
    /* eslint-enable no-restricted-syntax */
    const ex = at[2 * a] + t * dx - px,
      ey = at[2 * a + 1] + t * dy - py,
      d = ex * ex + ey * ey
    if (d < best) {
      best = d
      bestEdge = e
      bestT = t
    }
  }
  weights[edges[bestEdge]] += 1 - bestT
  weights[edges[bestEdge + 1]] += bestT
  return weights
}

/** The reading `blendWeights` places in the space, handed to `inTriangle` in place. */
const reading = new Float64Array(2)

/** Whether the reading (`reading`) falls in a triangle of `run`, the last one found first; its
 *  barycentric coordinates written into `weights` when it does. */
function inTriangle(run: BlendSpaceRun, weights: Float64Array) {
  const { at, triangles } = run,
    px = reading[0],
    py = reading[1],
    count = triangles.length / 3
  for (let k = 0; k < count; k++) {
    const t = ((run.last + k) % count) * 3,
      a = triangles[t],
      b = triangles[t + 1],
      c = triangles[t + 2]
    const ax = at[2 * a],
      ay = at[2 * a + 1],
      v0x = at[2 * b] - ax,
      v0y = at[2 * b + 1] - ay,
      v1x = at[2 * c] - ax,
      v1y = at[2 * c + 1] - ay,
      v2x = px - ax,
      v2y = py - ay,
      det = v0x * v1y - v1x * v0y
    const u = (v2x * v1y - v1x * v2y) / det,
      v = (v0x * v2y - v2x * v0y) / det
    if (u < -EPSILON || v < -EPSILON || u + v > 1 + EPSILON) continue
    run.last = t / 3
    weights[a] = 1 - u - v
    weights[b] = u
    weights[c] = v
    return true
  }
  return false
}
