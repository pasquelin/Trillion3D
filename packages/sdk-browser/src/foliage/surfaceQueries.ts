import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import {
  copyMatrix4,
  determinantIsNegative,
  determinantMatrix4,
  multiplyMatrix4,
} from '../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../math/src/matrix/matrix4Inverse.ts'
import {
  crossVector3,
  transformAffinePoint,
  transformDirectionRow,
} from '../../../math/src/vector/vector.ts'
import type { Model } from '../physics/tiles/tilePlace.ts'
import type { ModelCollides } from '../session/world/models/loadedModel.ts'
import { ModelInstances } from '../session/world/models/modelInstances.ts'
import { heldSurface, type HeldSurface } from './modelSurface.ts'
import { rayBoxEntry, rayHit } from './surfaceTree.ts'
import { eachCopy, type Meets } from './copyIndex.ts'
import type { RayQuery } from './surfaceInputs.ts'
import { helperRoots } from '../session/world/helperMark.ts'

/** What `world.raycastNow` and `world.overlapNow` may be told; every field is optional. */
export interface SurfaceQueryOptions {
  /** The objects tested, with their subtrees; unset, every model of the scene. */
  objects?: readonly Object3D[]
  /** The objects passed by, with their subtrees; none by default. */
  skip?: readonly Object3D[]
  /** The farthest a ray's hit may lie, in world units, 0 or more, as `world.raycast` reads it;
   *  unset, any. */
  reach?: number
  /** The helper marks are met too — a light's helper, a terrain's grass —; passed by otherwise, as
   *  `world.raycast` passes them. */
  helpers?: boolean
}

/** What a model's surface answers a ray (`world.raycastNow`). */
export interface SurfaceHit {
  /** The model hit — a placement of it, or a model's instances. */
  object: Object3D
  /** For a model's instances, the copy hit: its rank in their `instanceMatrix`. */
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
  /** For a model's instances, the copy met: its rank in their `instanceMatrix`. */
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
  /** Its turn, a quaternion, made unit; none, the world's axes. */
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

/** A model a query tests (`tested`): its surface held, and what of it collides. */
export type Tested = { model: Model; held: HeldSurface; collides: ModelCollides | null }

/**
 * The models of `models` a query tests, each with the surface it holds and what of it collides:
 * shown, among `objects` when named, none `skip` names nor a helper mark unless asked (`helpers`,
 * as `world.raycast` passes them), its surface read (`model.surface()`) and holding a triangle. A
 * model that collides with nothing (`collision` false) is passed by, as the physics holds no body
 * of it — but not a model's instances, which are what they are whatever a flag says: decoration to
 * the physics, they are the surface a foliage brush places and erases by. A tile whose node the
 * physics does not hold (`_collides`: set aside by `setNodeCollision`, or no placed cell drawing
 * it) is passed by, as the physics' queries pass it.
 */
export function* tested(models: Iterable<Model>, options: SurfaceQueryOptions) {
  const helpers = options.helpers ? [] : helperRoots()
  for (const model of models) {
    if (!shown(model)) continue
    if (model.collision === false && !(model instanceof ModelInstances)) continue
    if (options.objects && !under(model, options.objects)) continue
    if (options.skip && under(model, options.skip)) continue
    if (helpers.length && under(model, helpers)) continue
    const held = heldSurface(model)
    if (held?.tiles.length) yield { model, held, collides: model._collides?.() ?? null } as Tested
  }
}

/** Scratch: a copy's matrix, a world of a model and its inverse, the inverse of an object's own
 *  world, and a product. */
const copy = new Float64Array(16),
  world = new Float64Array(16),
  inverse = new Float64Array(16),
  own = new Float64Array(16),
  local = new Float64Array(16)

/** `out` made the inverse of `m`; false for a matrix of no volume — a scale of 0, the way a copy is
 *  hidden — or not finite, which meets nothing: its inverse would bring every point to one. */
function inverted(out: Float64Array, m: ArrayLike<number>) {
  const determinant = determinantMatrix4(m)
  if (determinant === 0 || !Number.isFinite(determinant)) return false
  invertMatrix4(out, m)
  return true
}

/** `world` made `model`'s — copy `index`'s for a model's instances, the object's world times its
 *  matrix —, and `inverse` its inverse; false for a world of no volume (`inverted`). */
function worldOf(model: Model, index: number | undefined) {
  const placed = model.matrixWorld.elements
  if (index === undefined) world.set(placed)
  else {
    copyMatrix4(copy, (model as ModelInstances).instanceMatrix.array, 0, 16 * index)
    multiplyMatrix4(world, placed, copy)
  }
  return inverted(inverse, world)
}

/**
 * Each world `tested`'s model stands at with a volume, `visit(index, back, placed)` with its rank,
 * the inverse of the world and the world, until a visit answers `true`: a model's own, `index`
 * none; a model's instances' at each copy drawn whose box `meets` the query's shape (`eachCopy`,
 * `copyIndex.ts`), that shape taken into the object's own frame by `into` with that frame's
 * inverse. An object of no volume holds no copy a query meets.
 */
export function eachWorld(
  { model, held }: Tested,
  into: (back: Float64Array) => Meets,
  visit: (index: number | undefined, back: Float64Array, placed: Float64Array) => boolean,
) {
  if (!(model instanceof ModelInstances)) {
    if (worldOf(model, undefined)) visit(undefined, inverse, world)
    return
  }
  if (!inverted(own, model.matrixWorld.elements)) return
  const met = (index: number) => worldOf(model, index) && visit(index, inverse, world)
  eachCopy(model, held.box, into(own), met)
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
  { model, held, collides }: Tested,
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

/** The world normal of the triangle at `best`'s slot, as its winding orients it in the world: the
 *  inverse transpose of what brings the tile there, its sign the determinant's — a mirror turns the
 *  corners the other way round, and the side their winding faces with them. */
function normalOf(best: Required<Best>) {
  const tile = best.held.tiles[best.tile],
    c = tile.tree.corners,
    at = 9 * best.slot
  const e1 = [0, 1, 2].map((a) => c[at + 3 + a] - c[at + a]),
    e2 = [0, 1, 2].map((a) => c[at + 6 + a] - c[at + a])
  const n = crossVector3([0, 0, 0], e1, e2)
  worldOf(best.model, best.index)
  multiplyMatrix4(local, tile.inverse as Float64Array, inverse)
  const side = determinantIsNegative(local) ? -1 : 1
  const out = new Vector3(
    side * (local[0] * n[0] + local[1] * n[1] + local[2] * n[2]),
    side * (local[4] * n[0] + local[5] * n[1] + local[6] * n[2]),
    side * (local[8] * n[0] + local[9] * n[1] + local[10] * n[2]),
  )
  return out.normalize()
}

/** Scratch of a ray: taken into a world's frame, and into an object's own with its reciprocal. */
const worldOrigin = [0, 0, 0],
  worldDirection = [0, 0, 0],
  ownOrigin = [0, 0, 0],
  ownDirection = [0, 0, 0],
  ownReciprocal = [0, 0, 0]

/**
 * The nearest triangle of the surfaces the scene's models hold the ray meets, at once
 * (`world.raycastNow`, the reference's line trace against complex collision): each model `tested`
 * names at each of its worlds (`eachWorld`) — a model's instances at each copy drawn, found by the
 * boxes of their index (`copyIndex.ts`) —, either face, within the reach; `null` for none. The ray
 * is checked at its door (`rayQuery`) and taken into each world's frame, its parameter kept: no
 * rounding of a hit's distance by a scale. Cost: per model, a box test — for a model's instances,
 * the index's nodes and copies whose boxes the ray meets before the best hit —; per tile its box
 * meets, a walk of its tree.
 */
export function raycastNow(models: Iterable<Model>, query: RayQuery) {
  const { origin: o, direction: d, reach, options } = query
  const best: Best = { t: reach }
  // The ray in an object's own frame, its parameter kept: a copy whose box it misses, or meets past
  // the best hit, is passed by.
  const into = (back: Float64Array): Meets => {
    transformAffinePoint(ownOrigin, back, o[0], o[1], o[2])
    direction(ownDirection, back, d)
    for (let a = 0; a < 3; a++) ownReciprocal[a] = 1 / ownDirection[a]
    return (boxes, at) => rayBoxEntry(boxes, at, ownOrigin, ownReciprocal, best.t) !== Infinity
  }
  for (const one of tested(models, options))
    eachWorld(one, into, (index, back) => {
      const from = transformAffinePoint(worldOrigin, back, o[0], o[1], o[2])
      rayAgainst(one, from, direction(worldDirection, back, d), best, index)
      return false
    })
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
