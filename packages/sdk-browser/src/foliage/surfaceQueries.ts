import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type { Ray } from '../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { multiplyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../math/src/matrix/matrix4Inverse.ts'
import { placedSphere } from '../../../math/src/geometry/sphere.ts'
import {
  length3,
  transformDirectionRow,
  transformPointRow,
} from '../../../math/src/vector/vector.ts'
import type { Model } from '../physics/tiles/tilePlace.ts'
import { heldSurface, type HeldSurface } from './modelSurface.ts'
import { boxOverlap, rayBoxEntry, rayHit, type OrientedBox } from './surfaceTree.ts'
import { helperRoots } from '../session/world/helperMark.ts'

/** What `world.raycastNow` and `world.overlapNow` may be told; every field is optional. */
export interface SurfaceQueryOptions {
  /** The objects tested, with their subtrees; unset, every model of the scene. */
  objects?: readonly Object3D[]
  /** The objects passed by, with their subtrees; none by default. */
  skip?: readonly Object3D[]
  /** The farthest a ray's hit may lie, in world units, above 0; unset, any. */
  reach?: number
  /** The helper marks are met too — a light's helper, a terrain's grass —; passed by otherwise, as
   *  `world.raycast` passes them. */
  helpers?: boolean
}

/** What a model's surface answers a ray (`world.raycastNow`). */
export interface SurfaceHit {
  /** The model hit — a placement of it, or a model's instances. */
  object: Object3D
  /** For a model's instances, the copy hit. */
  instanceId?: number
  /** The world point hit. */
  point: Vector3
  /** The unit world normal of the triangle hit, as its winding orients it. */
  normal: Vector3
  /** Distance from the ray's origin to `point`, world units. */
  distance: number
  /** The triangle hit, its rank in `model.surface()`. */
  triangle: number
  /** The rank of the source node whose collider holds it, and its glTF material (-1 for none). */
  node: number
  material: number
}

/** What a model's surface answers a box (`world.overlapNow`): the first triangle met. */
export interface SurfaceOverlap {
  object: Object3D
  instanceId?: number
  triangle: number
  node: number
  material: number
}

/** A box in the world: its centre, its half extents along its axes, and its turn (none: the world's
 *  axes). */
export interface OverlapBox {
  center: { x: number; y: number; z: number }
  halfExtents: { x: number; y: number; z: number }
  rotation?: { x: number; y: number; z: number; w: number }
}

/** Whether `node` or a node above it is one of `list`. */
function under(node: Object3D, list: readonly Object3D[]) {
  for (let at: Object3D | null = node; at; at = at.parent) if (list.includes(at)) return true
  return false
}

/** Whether `node` and every node above it is shown. */
function shown(node: Object3D) {
  for (let at: Object3D | null = node; at; at = at.parent) if (!at.visible) return false
  return true
}

/** The models of `models` a query tests, each with the surface it holds: shown, among `objects`
 *  when named, none `skip` names nor a helper mark unless asked (`helpers`, as `world.raycast`
 *  passes them), its surface read (`model.surface()`). */
function* tested(models: Iterable<Model>, options: SurfaceQueryOptions) {
  const helpers = options.helpers ? [] : helperRoots()
  for (const model of models) {
    if (!shown(model)) continue
    if (options.objects && !under(model, options.objects)) continue
    if (options.skip && under(model, options.skip)) continue
    if (helpers.length && under(model, helpers)) continue
    const held = heldSurface(model)
    if (held) yield { model, held }
  }
}

/** Scratch: a copy's matrix, a world of a model and its inverse, and a product. */
const copy = new Float64Array(16),
  world = new Float64Array(16),
  inverse = new Float64Array(16),
  local = new Float64Array(16)

/** A model's instances as the queries read them: its copies' matrices and how many are drawn. */
type Copies = Model & {
  isModelInstances: true
  count: number
  instanceMatrix: { array: Float32Array }
}
const isCopies = (model: Model): model is Copies =>
  (model as unknown as Partial<Copies>).isModelInstances === true

/** `world` made `model`'s — copy `index`'s for a model's instances —, and `inverse` its inverse. */
function worldOf(model: Model, index: number | undefined) {
  const own = model.matrixWorld.elements as Float64Array
  if (index === undefined || !isCopies(model)) world.set(own)
  else {
    copy.set(model.instanceMatrix.array.subarray(16 * index, 16 * index + 16))
    multiplyMatrix4(world, own, copy)
  }
  invertMatrix4(inverse, world)
}

/** Scratch: a sphere. */
const sphere = [0, 0, 0, 0]

/**
 * Each world `model` stands at — its own; a model's instances' at each copy up to its count (those
 * the foliage density leaves undrawn too, as the reference keeps their bodies), `index` its
 * rank, those whose sphere `near` refuses passed by before any inverse is made —, `visit` called
 * with the world in `world` and its inverse in `inverse`. Cost: per copy a product and a sphere,
 * an inverse for the copies `near` keeps.
 */
function eachWorld(
  model: Model,
  box: ArrayLike<number>,
  near: (sphere: number[]) => boolean,
  visit: (index: number | undefined) => void,
) {
  if (!isCopies(model)) {
    worldOf(model, undefined)
    return visit(undefined)
  }
  const own = model.matrixWorld.elements as Float64Array,
    matrices = model.instanceMatrix.array
  for (let index = 0; index < model.count; index++) {
    copy.set(matrices.subarray(16 * index, 16 * index + 16))
    multiplyMatrix4(world, own, copy)
    if (!near(placedSphere(sphere, world, box))) continue
    invertMatrix4(inverse, world)
    visit(index)
  }
}

/** `m` applied to the point `p` (`point`) or the direction (`direction`), into `out`. */
const point = (out: number[], m: ArrayLike<number>, p: ArrayLike<number>) => {
  for (let a = 0; a < 3; a++) out[a] = transformPointRow(m, a, p[0], p[1], p[2])
  return out
}
const direction = (out: number[], m: ArrayLike<number>, p: ArrayLike<number>) => {
  for (let a = 0; a < 3; a++) out[a] = transformDirectionRow(m, a, p[0], p[1], p[2])
  return out
}

/** The best hit of one world of a model: its parameter along the ray, its tile and its slot. */
type Best = {
  t: number
  held?: HeldSurface
  tile?: number
  slot?: number
  index?: number
  model?: Model
}

/** The ray `o + t · d`, in a model's frame, against each of its tiles nearer than `best.t`. */
function rayAgainst(
  held: HeldSurface,
  o: number[],
  d: number[],
  best: Best,
  model: Model,
  index?: number,
) {
  const inv = d.map((x) => 1 / x)
  if (rayBoxEntry(held.box, 0, o, inv, best.t) === Infinity) return
  const to = [0, 0, 0],
    dir = [0, 0, 0]
  held.tiles.forEach((tile, k) => {
    if (rayBoxEntry(tile.box, 0, o, inv, best.t) === Infinity) return
    const hit = rayHit(
      tile.tree,
      point(to, tile.inverse, o),
      direction(dir, tile.inverse, d),
      best.t,
    )
    if (hit) Object.assign(best, { t: hit.t, held, tile: k, slot: hit.slot, index, model })
  })
}

/** The world normal of the triangle at `best`'s slot, as its winding orients it. */
function normalOf(best: Required<Best>) {
  const tile = best.held.tiles[best.tile],
    c = tile.tree.corners,
    at = 9 * best.slot
  const e1 = [0, 1, 2].map((a) => c[at + 3 + a] - c[at + a]),
    e2 = [0, 1, 2].map((a) => c[at + 6 + a] - c[at + a])
  const n = [
    e1[1] * e2[2] - e1[2] * e2[1],
    e1[2] * e2[0] - e1[0] * e2[2],
    e1[0] * e2[1] - e1[1] * e2[0],
  ]
  // A normal goes to the world by the inverse transpose of the placement that brings it there.
  worldOf(best.model, best.index)
  multiplyMatrix4(local, tile.inverse as Float64Array, inverse)
  const out = new Vector3(
    local[0] * n[0] + local[1] * n[1] + local[2] * n[2],
    local[4] * n[0] + local[5] * n[1] + local[6] * n[2],
    local[8] * n[0] + local[9] * n[1] + local[10] * n[2],
  )
  return out.normalize()
}

/** `reach` checked: a distance above 0, or none. */
function checkedReach(reach: number | undefined) {
  if (reach === undefined) return Infinity
  if (!(reach > 0))
    throw new EngineError('INVALID_RAYCAST_REACH', 'reach is a distance above 0', { reach })
  return reach
}

/**
 * The nearest triangle of the surfaces the scene's models hold the ray meets, at once
 * (`world.raycastNow`, the reference's line trace against complex collision): each model shown,
 * among `objects` and none of `skip`, whose surface was read (`model.surface()`), at each of its
 * worlds — a model's instances at each copy up to its count —, either face; `null` for none. The ray is
 * taken into each world's frame, its parameter kept: no rounding of a hit's distance by a scale.
 * Cost: per world, a box test; per tile its box meets, a walk of its tree.
 */
export function raycastNow(models: Iterable<Model>, ray: Ray, options: SurfaceQueryOptions = {}) {
  const length = ray.direction.length()
  if (!(length > 0)) return null
  const reach = checkedReach(options.reach)
  const d = [ray.direction.x / length, ray.direction.y / length, ray.direction.z / length],
    o = [ray.origin.x, ray.origin.y, ray.origin.z]
  const best: Best = { t: reach }
  const lo = [0, 0, 0],
    ld = [0, 0, 0]
  // A copy whose sphere the ray passes by, or meets past the best hit, is passed by.
  const near = ([x, y, z, r]: number[]) => {
    const along = (x - o[0]) * d[0] + (y - o[1]) * d[1] + (z - o[2]) * d[2]
    const off = length3(x - o[0] - along * d[0], y - o[1] - along * d[1], z - o[2] - along * d[2])
    return off <= r && along + r >= 0 && along - r < best.t
  }
  for (const { model, held } of tested(models, options))
    eachWorld(model, held.box, near, (index) =>
      rayAgainst(held, point(lo, inverse, o), direction(ld, inverse, d), best, model, index),
    )
  if (!best.held) return null
  const found = best as Required<Best>
  const tile = found.held.tiles[found.tile]
  return {
    object: found.model,
    ...(found.index !== undefined && { instanceId: found.index }),
    point: new Vector3(o[0] + d[0] * found.t, o[1] + d[1] * found.t, o[2] + d[2] * found.t),
    normal: normalOf(found),
    distance: found.t,
    triangle: tile.first + tile.tree.ranks[found.slot],
    node: tile.node,
    material: tile.material,
  } satisfies SurfaceHit
}

/** The world box `box` as its centre, unit axes and half extents, refused unless its half extents
 *  are finite and 0 or more. */
function orientedOf(box: OverlapBox): OrientedBox & { corners: number[][] } {
  const { center: c, halfExtents: h, rotation: q = { x: 0, y: 0, z: 0, w: 1 } } = box
  const half = [h.x, h.y, h.z]
  if (!half.every((x) => x >= 0 && Number.isFinite(x)))
    throw new EngineError('INVALID_OVERLAP', 'a box has finite half extents of 0 or more', { half })
  const { x, y, z, w } = q
  const axes = [
    1 - 2 * (y * y + z * z),
    2 * (x * y + w * z),
    2 * (x * z - w * y),
    2 * (x * y - w * z),
    1 - 2 * (x * x + z * z),
    2 * (y * z + w * x),
    2 * (x * z + w * y),
    2 * (y * z - w * x),
    1 - 2 * (x * x + y * y),
  ]
  const centre = [c.x, c.y, c.z]
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) =>
    [0, 1, 2].map(
      (a) =>
        centre[a] +
        (k & 1 ? 1 : -1) * half[0] * axes[a] +
        (k & 2 ? 1 : -1) * half[1] * axes[3 + a] +
        (k & 4 ? 1 : -1) * half[2] * axes[6 + a],
    ),
  )
  return { centre, axes, half, corners }
}

/** The box of the points `corners`, each taken by `m`. */
function boundsOf(corners: number[][], m: ArrayLike<number>) {
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity],
    p = [0, 0, 0]
  for (const corner of corners) {
    point(p, m, corner)
    for (let a = 0; a < 3; a++)
      [box[a], box[3 + a]] = [Math.min(box[a], p[a]), Math.max(box[3 + a], p[a])]
  }
  return box
}

/** Whether two boxes, six numbers each, meet. */
const meet = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  [0, 1, 2].every((k) => a[k] <= b[3 + k] && b[k] <= a[3 + k])

/**
 * The first triangle of the surfaces the scene's models hold the box meets, at once
 * (`world.overlapNow`, the reference's `OverlapBlockingTestByChannel` against complex collision):
 * each model as `raycastNow` tests it, at each of its worlds; `null` for none. The box is tested
 * in the world, each leaf's triangles brought there, exact under any placement.
 */
export function overlapNow(
  models: Iterable<Model>,
  box: OverlapBox,
  options: SurfaceQueryOptions = {},
): SurfaceOverlap | null {
  const oriented = orientedOf(box)
  let found: SurfaceOverlap | null = null
  const toTile = new Float64Array(16),
    toWorld = new Float64Array(16)
  // A copy whose sphere lies past the sphere about the box is passed by.
  const reach = length3(oriented.half[0], oriented.half[1], oriented.half[2])
  const near = ([x, y, z, r]: number[]) =>
    length3(x - oriented.centre[0], y - oriented.centre[1], z - oriented.centre[2]) <= r + reach
  for (const { model, held } of tested(models, options)) {
    eachWorld(model, held.box, near, (index) => {
      if (found || !meet(boundsOf(oriented.corners, inverse), held.box)) return
      for (const tile of held.tiles) {
        multiplyMatrix4(toTile, tile.inverse as Float64Array, inverse)
        const cull = boundsOf(oriented.corners, toTile)
        if (!meet(cull, tile.tree.boxes)) continue
        multiplyMatrix4(toWorld, world, tile.placement as Float64Array)
        const rank = boxOverlap(tile.tree, cull, oriented, toWorld)
        if (rank < 0) continue
        found = {
          object: model,
          ...(index !== undefined && { instanceId: index }),
          triangle: tile.first + rank,
          node: tile.node,
          material: tile.material,
        }
        return
      }
    })
    if (found) break
  }
  return found
}
