// What the hard charts' tests share (`hard.ts`): the passages a tour cuts, the solids a glide
// carries the eye into, and the lamps that move without being `movable`; a shape's box in the world
// (`worldBox`) and a point on a station's screen (`onScreen`). A glide is a straight line from one
// station's eye to the next one's (`tourAt`, the same easing on the three axes), so its whole line
// is tested against every solid laid — each mesh, each copy of an instanced one, its triangles in
// the world — and the eye is in one where it comes nearer to its surface than the camera's near
// plane, which then cuts the surface open and shows its inside.
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_NEAR } from '../../../packages/math/src/projection/camera.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { controls, pressControl } from '../controls.ts'
import type { Chart, ChartWorld, Vec3 } from './chart.ts'
import { dressed, freshPanels, STEP_MS } from './charts.fixture.ts'
import type { Station } from './hard.ts'

type Matrix = ReturnType<typeof math.matrix4>
type Node = ChartWorld['scene']['children'][number]
/** What a solid's shape is read through. */
interface Shape {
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

/** The passages of a tour of `stations` that cut (`glide: 0`), each named by the station it
 *  leaves, from 0 (`tourAt`: a station's glide is the passage leaving it toward the next). */
export const cutsOf = (stations: readonly Station[]) =>
  stations.flatMap(({ glide }, k) => (glide === 0 ? [k] : []))

/** A matrix's translation, rounded to the centimetre. */
const where = ({ elements: e }: Matrix) =>
  `(${[e[12]!, e[13]!, e[14]!].map((v) => v.toFixed(2)).join(', ')})`

/** A least and a greatest coordinate along one axis, metres. */
type Span = [least: number, greatest: number]

/** The world's box of `shape` carried by `matrix`: its least and greatest x, y and z, in turn. */
export function worldBox(shape: Pick<Shape, 'computeBoundingBox'>, matrix: Matrix) {
  const { min, max } = shape.computeBoundingBox()
  const [lo, hi] = [min.toArray(), max.toArray()]
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((c) =>
    math
      .vector3(c & 1 ? hi[0] : lo[0], c & 2 ? hi[1] : lo[1], c & 4 ? hi[2] : lo[2])
      .applyMatrix4(matrix)
      .toArray(),
  )
  return [0, 1, 2].map((i) => [
    Math.min(...corners.map((p) => p[i]!)),
    Math.max(...corners.map((p) => p[i]!)),
  ]) as [x: Span, y: Span, z: Span]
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
      return add(`${name} at ${where(shaped.matrixWorld)}`, shape, shaped.matrixWorld.clone())
    for (let k = 0; k < (shaped.count ?? 0); k++) {
      const matrix = shaped.matrixWorld.clone().multiply(shaped.getMatrixAt(k, copy))
      add(`${name}, copy ${k} at ${where(matrix)}`, shape, matrix)
    }
  })
  return solids
}

/** The shares of the way along the segment `a`..`b` inside the box `min`..`max` grown by `grow`
 *  on every side, or none. */
function within(a: Vec3, b: Vec3, min: Vec3, max: Vec3, grow: number) {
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
  const dot = (u: number[], v: number[]) => u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!
  const ab = sub(3, 0),
    ac = sub(6, 0)
  const ap = [p[0] - t[o]!, p[1] - t[o + 1]!, p[2] - t[o + 2]!]
  const at = (s: number, u: number) => {
    const q = [0, 1, 2].map((i) => t[o + i]! + s * ab[i]! + u * ac[i]!)
    return Math.hypot(p[0] - q[0]!, p[1] - q[1]!, p[2] - q[2]!)
  }
  const d1 = dot(ab, ap),
    d2 = dot(ac, ap)
  if (d1 <= 0 && d2 <= 0) return at(0, 0)
  const bp = [ap[0]! - ab[0]!, ap[1]! - ab[1]!, ap[2]! - ab[2]!]
  const d3 = dot(ab, bp),
    d4 = dot(ac, bp)
  if (d3 >= 0 && d4 <= d3) return at(1, 0)
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(d1 / (d1 - d3), 0)
  const cp = [ap[0]! - ac[0]!, ap[1]! - ac[1]!, ap[2]! - ac[2]!]
  const d5 = dot(ab, cp),
    d6 = dot(ac, cp)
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
export function crossingsOf(stations: readonly Station[], k: number, solids: readonly Solid[]) {
  const station = stations[k]!
  if (station.glide === 0) return []
  const a = station.eye,
    b = stations[(k + 1) % stations.length]!.eye
  const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  const along = (t: number): Vec3 => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ]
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

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
/** `a` made a metre long. */
export const norm = (a: Vec3): Vec3 => {
  const length = Math.hypot(...a)
  return [a[0] / length, a[1] / length, a[2] / length]
}

/** The screen point of `point` seen from `station` through an image `aspect` wide for its height,
 *  in the frame's units: −1 to 1 across and up, the world's up the camera's. */
export function onScreen(
  { eye, target, fov = 40 }: Station,
  aspect: number,
  point: Vec3,
): [number, number] {
  const forward = norm(sub(target, eye))
  const right = norm(cross(forward, [0, 1, 0]))
  const up = cross(right, forward)
  const d = sub(point, eye)
  const depth = dot(d, forward)
  assert.ok(depth > 0, 'before the eye')
  const slope = Math.tan((fov * Math.PI) / 360)
  return [dot(d, right) / (depth * slope * aspect), dot(d, up) / (depth * slope)]
}

/** `chart` dressed in a headless world, its panel told, at the load a page opens at. */
async function opened(t: TestContext, chart: Chart) {
  freshPanels(t)
  const { world, dressed: chartDressed } = await dressed(t, chart)
  controls(chart.controls!, chartDressed.onChange)
  const [least, most] = chart.controls!.load as readonly number[]
  return { world, least: least!, most: most! }
}

/** A box in the world, from its least corner to its greatest. */
interface Box {
  readonly min: Vec3
  readonly max: Vec3
}

/** A shape of the world over a sweep of its clock (`sweptBoxes`): its name and first place in
 *  words, the box it fills over the whole sweep, whether it moved, and — while it moves — the box
 *  it fills from each image to the next. */
export interface Swept extends Box {
  readonly name: string
  moves: boolean
  readonly steps: Box[]
}

/** The world's box of a local box `lo`..`hi` carried by the sixteen numbers `m`. */
function carried(lo: readonly number[], hi: readonly number[], m: ArrayLike<number>): Box {
  const min: [number, number, number] = [Infinity, Infinity, Infinity],
    max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (let c = 0; c < 8; c++) {
    const x = c & 1 ? hi[0]! : lo[0]!,
      y = c & 2 ? hi[1]! : lo[1]!,
      z = c & 4 ? hi[2]! : lo[2]!
    for (let a = 0; a < 3; a++) {
      const v = m[a]! * x + m[4 + a]! * y + m[8 + a]! * z + m[12 + a]!
      if (v < min[a]!) min[a] = v
      if (v > max[a]!) max[a] = v
    }
  }
  return { min, max }
}

/** Whether the sixteen numbers of `now` differ from `was`, which takes them. */
function moved(was: Float64Array, now: ArrayLike<number>, at = 0) {
  let differs = false
  for (let i = 0; i < 16; i++)
    if (was[i] !== now[at + i]) {
      differs = true
      was[i] = now[at + i]!
    }
  return differs
}

/**
 * Every shape of `world` — each mesh, each copy of an instanced one — as its clock runs `seconds`
 * on, image after image (`Swept`): a still one's box once, a moving one's whole sweep and each
 * step of it. Read where a test must hold whatever instant meets it: the world's clock and a
 * tour's are not coupled (a speed, a pause), so every phase of a motion meets every place of the
 * eye. The sweep is longer than a motion takes to come round where it must hold all of it.
 */
export function sweptBoxes(world: ChartWorld, seconds: number): Swept[] {
  const frames = Math.ceil((seconds * 1000) / STEP_MS)
  const locals = new Map<Shape, [number[], number[]]>()
  const local = (shape: Shape) => {
    let box = locals.get(shape)
    if (!box) {
      const { min, max } = shape.computeBoundingBox()
      locals.set(shape, (box = [min.toArray(), max.toArray()]))
    }
    return box
  }
  type Entry = { node: Node; copy: number; was: Float64Array; swept: Swept; last: Box }
  const entries: Entry[] = []
  const matrix = math.matrix4(),
    copied = math.matrix4()
  const pose = (node: Node, copy: number) => {
    const shaped = node as unknown as {
      matrixWorld: Matrix
      getMatrixAt(k: number, target: Matrix): Matrix
    }
    if (copy < 0) return shaped.matrixWorld.elements
    return matrix.copy(shaped.matrixWorld).multiply(shaped.getMatrixAt(copy, copied)).elements
  }
  for (let frame = 0; frame <= frames; frame++) {
    world.render()
    world.scene.updateMatrixWorld(true)
    if (frame === 0)
      world.scene.traverse((node: Node) => {
        const shaped = node as unknown as {
          geometry?: Shape
          count?: number
          getMatrixAt?: unknown
          name?: string
        }
        if (!shaped.geometry?.computeBoundingBox) return
        const copies = shaped.getMatrixAt ? (shaped.count ?? 0) : 0
        for (let copy = shaped.getMatrixAt ? 0 : -1; copy < copies; copy++) {
          const now = pose(node, copy)
          const box = carried(...local(shaped.geometry), now)
          const name = `${shaped.name || 'mesh'}${copy < 0 ? '' : `, copy ${copy}`} at (${[12, 13, 14].map((i) => now[i]!.toFixed(2)).join(', ')})`
          const swept = { name, min: [...box.min], max: [...box.max], moves: false, steps: [] }
          entries.push({
            node,
            copy,
            was: Float64Array.from(now),
            swept: swept as unknown as Swept,
            last: box,
          })
        }
      })
    else
      for (const entry of entries) {
        const now = pose(entry.node, entry.copy)
        if (!moved(entry.was, now)) continue
        const { geometry } = entry.node as unknown as { geometry: Shape }
        const box = carried(...local(geometry), now)
        const { swept, last } = entry
        swept.moves = true
        const min = [0, 1, 2].map((a) => Math.min(last.min[a]!, box.min[a]!)) as unknown as Vec3
        const max = [0, 1, 2].map((a) => Math.max(last.max[a]!, box.max[a]!)) as unknown as Vec3
        swept.steps.push({ min, max })
        for (let a = 0; a < 3; a++) {
          ;(swept.min as number[])[a] = Math.min(swept.min[a]!, min[a]!)
          ;(swept.max as number[])[a] = Math.max(swept.max[a]!, max[a]!)
        }
        entry.last = box
      }
  }
  return entries.map(({ swept }) => swept)
}

/** The seconds a tour's check sweeps the world's clock over at each load: longer than every
 *  motion of a hard chart takes to come round — the shadow yard's ring, 18 s, the slowest. */
const TOUR_SWEEP_SECONDS = 20

/** Every load of `chart` (`controls.load`), from the least to the greatest, each with the first
 *  solid the glides of the tour of `stations` carry the eye into, in words: a still one by its
 *  triangles (`firstCrossing`), a moving one by the box it fills from each image to the next as
 *  the world's clock runs over `seconds` (`sweptBoxes`) — whatever instant of it meets the eye, for
 *  the world's clock and the tour's are not coupled. None when the tour glides through air. */
export async function tourThroughSolids(
  t: TestContext,
  chart: Chart,
  stations: readonly Station[],
  seconds = TOUR_SWEEP_SECONDS,
) {
  const { world, least, most } = await opened(t, chart)
  const crossed: string[] = []
  for (let load = least; load <= most; load++) {
    pressControl('load', load)
    const movers = sweptBoxes(world, seconds).filter(({ moves }) => moves)
    const still = firstCrossing(stations, solidsOf(world))
    if (still) crossed.push(`load ${load}: ${still}`)
    for (const [k, station] of stations.entries()) {
      if (station.glide === 0) continue
      const a = station.eye,
        b = stations[(k + 1) % stations.length]!.eye
      const met = movers.find(({ steps }) =>
        steps.some(({ min, max }) => within(a, b, min, max, DEFAULT_NEAR)),
      )
      if (met)
        crossed.push(
          `load ${load}: passage ${k}→${(k + 1) % stations.length} meets ${met.name}, moving`,
        )
    }
  }
  return crossed
}

type Lamp = Node & {
  isLight?: boolean
  mobility?: string
  kind?: string
  target?: { position: { x: number; y: number; z: number } }
}

/** Where each light of `world` stands and what it aims at, in the world, by the light. */
function lampPoses(world: ChartWorld) {
  world.scene.updateMatrixWorld(true)
  const poses = new Map<Lamp, string>()
  world.scene.traverse((node: Node) => {
    const lamp = node as Lamp
    if (!lamp.isLight) return
    const aim = lamp.target?.position
    const pose = [...(lamp as unknown as { matrixWorld: Matrix }).matrixWorld.elements]
    if (aim) pose.push(aim.x, aim.y, aim.z)
    poses.set(lamp, pose.map((v) => v.toFixed(6)).join())
  })
  return poses
}

/** The lights of `chart` whose place or aim its clock moves, at its greatest load, that are not
 *  `movable`, each by its kind and name: none when every lamp that moves says so. */
export async function stillLampsThatMove(t: TestContext, chart: Chart) {
  const { world, most } = await opened(t, chart)
  pressControl('load', most)
  world.render()
  const before = lampPoses(world)
  for (let tick = 0; tick < 7; tick++) world.render()
  const after = lampPoses(world)
  return [...after]
    .filter(([lamp, pose]) => before.has(lamp) && before.get(lamp) !== pose)
    .filter(([lamp]) => lamp.mobility !== 'movable')
    .map(([lamp]) => `${lamp.kind} ${lamp.name || ''} (${lamp.mobility})`)
}
