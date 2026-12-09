// The solids a hard chart lays and the glides of its tour that carry the eye into them (`hard.ts`):
// a shape's box in the world (`worldBox`), every mesh and every copy of an instanced one as a solid
// (`solidsOf`), and the first one a glide meets (`firstCrossing`). A glide is a straight line from
// one station's eye to the next one's (`tourAt`, the same easing on the three axes), so its whole
// line is tested against each solid's triangles in the world, and the eye is in one where it comes
// nearer to its surface than the camera's near plane, which then cuts the surface open and shows
// its inside.
import { DEFAULT_NEAR } from '../../../packages/math/src/projection/camera.ts'
import { boxTransform } from '../../../packages/math/src/geometry/box.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import type { ChartWorld, Vec3 } from './chart.ts'
import type { Station } from './hard.ts'
import { dotVector3 } from '../../../packages/math/src/vector/vector.ts'
import { lerp } from '../../../packages/math/src/scalar/reals.ts'

export type Matrix = ReturnType<typeof math.matrix4>
export type Node = ChartWorld['scene']['children'][number]
/** What a solid's shape is read through. */
export interface Shape {
  computeBoundingBox(): { min: { toArray(): number[] }; max: { toArray(): number[] } }
  attributes: Record<
    string,
    { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }
  >
  index: { count: number; getX(i: number): number } | null
}

/** A solid laid: its name and place in words, its shape, the matrix into the world, and the
 *  world's box round it. */
interface Solid {
  readonly name: string
  readonly shape: Shape
  readonly matrix: Matrix
  readonly min: Vec3
  readonly max: Vec3
}

/** The step the eye's line is walked at near a solid, metres. */
const STEP = 0.01

/** The translation of the sixteen numbers `e` of a matrix, rounded to the centimetre. */
export const where = (e: ArrayLike<number>) =>
  `(${[e[12]!, e[13]!, e[14]!].map((v) => v.toFixed(2)).join(', ')})`

/** A least and a greatest coordinate along one axis, metres. */
type Span = [least: number, greatest: number]

/** Three coordinates, x, y and z, a box's corner kept and grown. */
export type Corner = [number, number, number]

/** A box in the world, from its least corner to its greatest. */
export interface Box {
  readonly min: Corner
  readonly max: Corner
}

/** The local box carried and the world's box it gives (`carried`), a call's alone. */
const LOCAL = new Float64Array(6),
  CARRIED = new Float64Array(6)

/** The world's box of a local box `lo`..`hi` carried by the sixteen numbers `m` of a matrix: the
 *  engine's own (`boxTransform`). */
export function carried(lo: readonly number[], hi: readonly number[], m: ArrayLike<number>): Box {
  LOCAL.set(lo, 0)
  LOCAL.set(hi, 3)
  boxTransform(CARRIED, 0, LOCAL, 0, m)
  return {
    min: [CARRIED[0]!, CARRIED[1]!, CARRIED[2]!],
    max: [CARRIED[3]!, CARRIED[4]!, CARRIED[5]!],
  }
}

/** The world's box of `shape` carried by `matrix`: its least and greatest x, y and z, in turn. */
export function worldBox(shape: Pick<Shape, 'computeBoundingBox'>, matrix: Matrix) {
  const { min, max } = shape.computeBoundingBox()
  const box = carried(min.toArray(), max.toArray(), matrix.elements)
  return [0, 1, 2].map((i) => [box.min[i], box.max[i]]) as [x: Span, y: Span, z: Span]
}

/** Every solid standing in `world`'s scene: each mesh, each copy of an instanced one. */
export function solidsOf(world: ChartWorld): Solid[] {
  world.scene.updateMatrixWorld(true)
  const solids: Solid[] = []
  const copy = math.matrix4()
  const add = (name: string, shape: Shape, matrix: Matrix) => {
    const [x, y, z] = worldBox(shape, matrix)
    solids.push({ name, shape, matrix, min: [x[0], y[0], z[0]], max: [x[1], y[1], z[1]] })
  }
  world.scene.traverse((node: Node) => {
    const shaped = node as unknown as {
      geometry?: Shape
      material?: unknown
      matrixWorld: Matrix
      count?: number
      getMatrixAt?(k: number, target: Matrix): Matrix
      name?: string
    }
    const shape = shaped.geometry
    if (!shaped.material || !shape?.attributes?.position) return
    const name = shaped.name || 'mesh'
    if (!shaped.getMatrixAt)
      return add(
        `${name} at ${where(shaped.matrixWorld.elements)}`,
        shape,
        shaped.matrixWorld.clone(),
      )
    for (let k = 0; k < (shaped.count ?? 0); k++) {
      const matrix = shaped.matrixWorld.clone().multiply(shaped.getMatrixAt(k, copy))
      add(`${name}, copy ${k} at ${where(matrix.elements)}`, shape, matrix)
    }
  })
  return solids
}

/** The shares of the way along the segment `a`..`b` inside the box `min`..`max` grown by `grow`
 *  on every side, or none. */
export function within(a: Vec3, b: Vec3, min: Vec3, max: Vec3, grow: number) {
  let near = 0,
    far = 1
  for (let i = 0; i < 3; i++) {
    const lo = min[i]! - grow,
      hi = max[i]! + grow,
      d = b[i]! - a[i]!
    if (Math.abs(d) < 1e-12) {
      if (a[i]! < lo || a[i]! > hi) return undefined
      continue
    }
    let t0 = (lo - a[i]!) / d,
      t1 = (hi - a[i]!) / d
    if (t0 > t1) [t0, t1] = [t1, t0]
    near = Math.max(near, t0)
    far = Math.min(far, t1)
    if (near > far) return undefined
  }
  return [near, far] as const
}

/** The triangles of `solid` in the world, nine numbers each. */
function trianglesOf({ shape, matrix }: Solid) {
  const position = shape.attributes.position!
  const point = math.vector3()
  const corners = new Float64Array(position.count * 3)
  for (let i = 0; i < position.count; i++) {
    point.set(position.getX(i), position.getY(i), position.getZ(i)).applyMatrix4(matrix)
    corners.set([point.x, point.y, point.z], i * 3)
  }
  const corner = shape.index ? (i: number) => shape.index!.getX(i) : (i: number) => i
  const count = shape.index ? shape.index.count : position.count
  const triangles = new Float64Array(count * 3)
  for (let i = 0; i < count; i++)
    triangles.set(corners.subarray(corner(i) * 3, corner(i) * 3 + 3), i * 3)
  return triangles
}

/** The distance from `p` to the triangle at `t[o..o+9]` (Ericson's closest point on a triangle). */
function toTriangle(p: Vec3, t: Float64Array, o: number) {
  const sub = (i: number, j: number) => [
    t[o + i]! - t[o + j]!,
    t[o + i + 1]! - t[o + j + 1]!,
    t[o + i + 2]! - t[o + j + 2]!,
  ]
  const ab = sub(3, 0),
    ac = sub(6, 0)
  const ap = [p[0] - t[o]!, p[1] - t[o + 1]!, p[2] - t[o + 2]!]
  const at = (s: number, u: number) => {
    const q = [0, 1, 2].map((i) => t[o + i]! + s * ab[i]! + u * ac[i]!)
    return Math.hypot(p[0] - q[0]!, p[1] - q[1]!, p[2] - q[2]!)
  }
  const d1 = dotVector3(ab, ap),
    d2 = dotVector3(ac, ap)
  if (d1 <= 0 && d2 <= 0) return at(0, 0)
  const bp = [ap[0]! - ab[0]!, ap[1]! - ab[1]!, ap[2]! - ab[2]!]
  const d3 = dotVector3(ab, bp),
    d4 = dotVector3(ac, bp)
  if (d3 >= 0 && d4 <= d3) return at(1, 0)
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(d1 / (d1 - d3), 0)
  const cp = [ap[0]! - ac[0]!, ap[1]! - ac[1]!, ap[2]! - ac[2]!]
  const d5 = dotVector3(ab, cp),
    d6 = dotVector3(ac, cp)
  if (d6 >= 0 && d5 <= d6) return at(0, 1)
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(0, d2 / (d2 - d6))
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6))
    return at(1 - w, w)
  }
  const denominator = 1 / (va + vb + vc)
  return at(vb * denominator, vc * denominator)
}

/** Every solid of `solids` the glide leaving station `k` of `stations` carries the eye into —
 *  nearer to its surface than the camera's near plane —, in the order met: the solid, the share of
 *  the way, where the eye is. None for a cut, which is no passage of the eye. */
function crossingsOf(stations: readonly Station[], k: number, solids: readonly Solid[]) {
  const station = stations[k]!
  if (station.glide === 0) return []
  const a = station.eye,
    b = stations[(k + 1) % stations.length]!.eye
  const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  const along = (t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
  const met: { t: number; name: string; at: string }[] = []
  for (const solid of solids) {
    const span = within(a, b, solid.min, solid.max, DEFAULT_NEAR)
    if (!span) continue
    const triangles = trianglesOf(solid)
    const steps = Math.max(1, Math.ceil(((span[1] - span[0]) * length) / STEP))
    for (let s = 0; s <= steps; s++) {
      const t = span[0] + ((span[1] - span[0]) * s) / steps
      const p = along(t)
      let nearest = Infinity
      for (let o = 0; o < triangles.length && nearest >= DEFAULT_NEAR; o += 9)
        nearest = Math.min(nearest, toTriangle(p, triangles, o))
      if (nearest >= DEFAULT_NEAR) continue
      met.push({ t, name: solid.name, at: `(${p.map((v) => v.toFixed(2)).join(', ')})` })
      break
    }
  }
  return met.sort((x, y) => x.t - y.t)
}

/** The first solid the glides of the tour of `stations` carry the eye into (`crossingsOf`), in
 *  words: the passage, the solid, where the eye meets it; none if the tour glides through air. */
export function firstCrossing(stations: readonly Station[], solids: readonly Solid[]) {
  for (const k of stations.keys()) {
    const [first] = crossingsOf(stations, k, solids)
    if (first)
      return `passage ${k}→${(k + 1) % stations.length} enters ${first.name} at ${first.at}`
  }
  return undefined
}
