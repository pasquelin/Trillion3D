import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type { Ray } from '../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { copyMatrix4, multiplyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../math/src/matrix/matrix4Inverse.ts'
import { placedSphere } from '../../../math/src/geometry/sphere.ts'
import {
  crossVector3,
  length3,
  transformAffinePoint,
  transformDirectionRow,
} from '../../../math/src/vector/vector.ts'
import type { Model } from '../physics/tiles/tilePlace.ts'
import type { ModelCollides } from '../session/world/models/loadedModel.ts'
import { heldSurface, type HeldSurface } from './modelSurface.ts'
import { rayBoxEntry, rayHit } from './surfaceTree.ts'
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
  /** The model met — a placement of it, or a model's instances. */
  object: Object3D
  /** For a model's instances, the copy met. */
  instanceId?: number
  /** The triangle met, its rank in `model.surface()`. */
  triangle: number
  /** The rank of the source node whose collider holds it, and its glTF material (-1 for none). */
  node: number
  material: number
}

/** A box in the world: its centre, its half extents along its axes, and its turn (none: the world's
 *  axes). */
export interface OverlapBox {
  /** Its centre, in the world. */
  center: { x: number; y: number; z: number }
  /** Half its size along each of its axes, world units, finite and 0 or more. */
  halfExtents: { x: number; y: number; z: number }
  /** Its turn, a unit quaternion; none, the world's axes. */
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

/** The models of `models` a query tests, each with the surface it holds and what of it collides:
 *  shown, among `objects` when named, none `skip` names nor a helper mark unless asked (`helpers`,
 *  as `world.raycast` passes them), its surface read (`model.surface()`), colliding (`collision`).
 *  A tile whose node the physics does not hold (`_collides`: set aside by `setNodeCollision`, or no
 *  placed cell drawing it) is passed by, as the physics' queries pass it. */
export function* tested(models: Iterable<Model>, options: SurfaceQueryOptions) {
  const helpers = options.helpers ? [] : helperRoots()
  for (const model of models) {
    if (!shown(model) || model.collision === false) continue
    if (options.objects && !under(model, options.objects)) continue
    if (options.skip && under(model, options.skip)) continue
    if (helpers.length && under(model, helpers)) continue
    const held = heldSurface(model)
    if (held) yield { model, held, collides: model._collides?.() ?? null }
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
    copyMatrix4(copy, model.instanceMatrix.array, 0, 16 * index)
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
 * with the inverse of the world and the world. Cost: per copy a product and a sphere, an inverse
 * for the copies `near` keeps.
 */
export function eachWorld(
  model: Model,
  box: ArrayLike<number>,
  near: (sphere: number[]) => boolean,
  visit: (index: number | undefined, back: Float64Array, placed: Float64Array) => void,
) {
  if (!isCopies(model)) {
    worldOf(model, undefined)
    return visit(undefined, inverse, world)
  }
  const own = model.matrixWorld.elements as Float64Array,
    matrices = model.instanceMatrix.array
  for (let index = 0; index < model.count; index++) {
    copyMatrix4(copy, matrices, 0, 16 * index)
    multiplyMatrix4(world, own, copy)
    if (!near(placedSphere(sphere, world, box))) continue
    invertMatrix4(inverse, world)
    visit(index, inverse, world)
  }
}

/** `m` applied to the direction `p`, its translation left out and its length kept, into `out`. */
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

/** Scratch of a ray against a model: its direction's reciprocal, and the ray in a tile's frame. */
const reciprocal = [0, 0, 0],
  tileOrigin = [0, 0, 0],
  tileDirection = [0, 0, 0]

/** The ray `o + t · d`, in a model's frame, against each of its tiles nearer than `best.t` whose
 *  node collides (`collides`, none: every node). */
function rayAgainst(
  { model, held, collides }: { model: Model; held: HeldSurface; collides: ModelCollides | null },
  o: number[],
  d: number[],
  best: Best,
  index?: number,
) {
  for (let a = 0; a < 3; a++) reciprocal[a] = 1 / d[a]
  if (rayBoxEntry(held.box, 0, o, reciprocal, best.t) === Infinity) return
  for (let k = 0; k < held.tiles.length; k++) {
    const tile = held.tiles[k]
    if (collides && !collides.holds(tile.node)) continue
    if (rayBoxEntry(tile.box, 0, o, reciprocal, best.t) === Infinity) continue
    const hit = rayHit(
      tile.tree,
      transformAffinePoint(tileOrigin, tile.inverse, o[0], o[1], o[2]),
      direction(tileDirection, tile.inverse, d),
      best.t,
    )
    if (!hit) continue
    best.t = hit.t
    best.held = held
    best.tile = k
    best.slot = hit.slot
    best.index = index
    best.model = model
  }
}

/** The world normal of the triangle at `best`'s slot, as its winding orients it. */
function normalOf(best: Required<Best>) {
  const tile = best.held.tiles[best.tile],
    c = tile.tree.corners,
    at = 9 * best.slot
  const e1 = [0, 1, 2].map((a) => c[at + 3 + a] - c[at + a]),
    e2 = [0, 1, 2].map((a) => c[at + 6 + a] - c[at + a])
  const n = crossVector3([0, 0, 0], e1, e2)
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
  const near = (sphere: number[]) => {
    const x = sphere[0],
      y = sphere[1],
      z = sphere[2],
      r = sphere[3]
    const along = (x - o[0]) * d[0] + (y - o[1]) * d[1] + (z - o[2]) * d[2]
    const off = length3(x - o[0] - along * d[0], y - o[1] - along * d[1], z - o[2] - along * d[2])
    return off <= r && along + r >= 0 && along - r < best.t
  }
  for (const one of tested(models, options))
    eachWorld(one.model, one.held.box, near, (index, back) =>
      rayAgainst(
        one,
        transformAffinePoint(lo, back, o[0], o[1], o[2]),
        direction(ld, back, d),
        best,
        index,
      ),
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
