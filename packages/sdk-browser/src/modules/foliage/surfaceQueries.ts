import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { determinantIsNegative, multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { crossVector3 } from '../../../../math/src/vector/vector.ts'
import {
  transformAffinePointFrom,
  transformDirectionFrom,
} from '../../../../math/src/vector/transformFrom.ts'
import type { Model } from '../../physics/tiles/engine.ts'
import { nearest, rayEnters, rayHit } from './surfaceTree.ts'
import type { Meets } from './copyIndex.ts'
import type { RayQuery } from './surfaceInputs.ts'
import {
  eachWorld,
  forgetTested,
  inverse,
  OWN,
  testOne,
  worldOf,
  type Models,
  type SurfaceWalk,
} from './surfaceWalk.ts'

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
  /** The unit world normal of the triangle hit, as its winding orients it in the world, a mirror
   *  included. */
  normal: Vector3
  /** Distance from the ray's origin to `point`, world units. */
  distance: number
  /** The triangle hit, its rank in `model.surface()`. */
  triangle: number
  /** The rank of the source node whose collider holds it, and its glTF material (-1 for none). */
  node: number
  /** The glTF material of the triangle hit (-1 for none). */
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
  /** The glTF material of the triangle met (-1 for none). */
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

/** The ray's parameter under way, the reach until a hit: its best hit's (`SurfaceWalk.best`). */
const reached = new Float64Array(1)

/** Scratch of a ray against a model: its direction's reciprocal, and the ray in a tile's frame. */
const reciprocal = new Float64Array(3),
  tileOrigin = new Float64Array(3),
  tileDirection = new Float64Array(3)

/** The ray `o + t · d`, in a world of the model `walk` tests — copy `index`'s —, against each of
 *  its tiles nearer than the best hit whose node collides (`collides`, none: every node). Every
 *  number goes from array to array (`transformAffinePointFrom`, `transformDirectionFrom`:
 *  docs/engine/rules-across-files.md, "No garbage in a frame"). */
function rayAgainst(walk: SurfaceWalk, o: Float64Array, d: Float64Array, index: number) {
  const { model, held, collides } = walk.tested,
    { best } = walk
  for (let a = 0; a < 3; a++) reciprocal[a] = 1 / d[a]
  if (!rayEnters(held.box, 0, o, reciprocal, reached)) return
  for (let k = 0; k < held.tiles.length; k++) {
    const tile = held.tiles[k]
    if (collides && !collides.holds(tile.node)) continue
    if (!rayEnters(tile.box, 0, o, reciprocal, reached)) continue
    transformAffinePointFrom(tileOrigin, 0, tile.inverse, o, 0)
    transformDirectionFrom(tileDirection, 0, tile.inverse, d, 0)
    const slot = rayHit(tile.tree, tileOrigin, tileDirection, reached)
    if (slot < 0) continue
    reached[0] = nearest[0]
    best.model = model
    best.index = index
    best.held = held
    best.tile = k
    best.slot = slot
  }
}

/** Scratch of the normal: the triangle's two edges, their cross, and what brings the tile into the
 *  world's inverse. */
const edges = new Float64Array(6),
  cross = new Float64Array(3),
  local = new Float64Array(16)

/** The world normal of the best hit's triangle, as its winding orients it in the world: the
 *  inverse transpose of what brings the tile there, its sign the determinant's — a mirror turns the
 *  corners the other way round, and the side their winding faces with them. */
function normalOf({ best }: SurfaceWalk) {
  const tile = best.held!.tiles[best.tile],
    c = tile.tree.corners,
    at = 9 * best.slot
  for (let a = 0; a < 3; a++) {
    edges[a] = c[at + 3 + a] - c[at + a]
    edges[3 + a] = c[at + 6 + a] - c[at + a]
  }
  crossVector3(cross, edges, edges, 0, 0, 3)
  worldOf(best.model!, best.index)
  multiplyMatrix4(local, tile.inverse as Float64Array, inverse)
  const side = determinantIsNegative(local) ? -1 : 1
  const out = new Vector3(
    side * (local[0] * cross[0] + local[1] * cross[1] + local[2] * cross[2]),
    side * (local[4] * cross[0] + local[5] * cross[1] + local[6] * cross[2]),
    side * (local[8] * cross[0] + local[9] * cross[1] + local[10] * cross[2]),
  )
  return out.normalize()
}

/** Scratch of a ray: taken into a world's frame, and into an object's own with its reciprocal. */
const worldOrigin = new Float64Array(3),
  worldDirection = new Float64Array(3),
  ownOrigin = new Float64Array(3),
  ownDirection = new Float64Array(3),
  ownReciprocal = new Float64Array(3)

/** The ray under way in an object's own frame, `back` that frame's inverse, its parameter kept. */
function rayInto(walk: SurfaceWalk, back: Float64Array) {
  const { origin: o, direction: d } = walk.best.ray!
  transformAffinePointFrom(ownOrigin, 0, back, o, 0)
  transformDirectionFrom(ownDirection, 0, back, d, 0)
  for (let a = 0; a < 3; a++) ownReciprocal[a] = 1 / ownDirection[a]
}

/** Whether the ray under way, in an object's own frame, meets the copy's box at word `at` of
 *  `boxes` before the best hit: a copy it misses, or meets past the best hit, passed by. */
const rayMeets: Meets = (boxes, at) => rayEnters(boxes, at, ownOrigin, ownReciprocal, reached)

/** The ray under way against the model tested at one of its worlds, `back` its inverse: never the
 *  end of the walk — a nearer hit may lie at the next. */
function rayWorld(walk: SurfaceWalk, index: number, back: Float64Array) {
  const { origin: o, direction: d } = walk.best.ray!
  transformAffinePointFrom(worldOrigin, 0, back, o, 0)
  transformDirectionFrom(worldDirection, 0, back, d, 0)
  rayAgainst(walk, worldOrigin, worldDirection, index)
  return false
}

/** The ray under way against `model`, where it is tested: `this` the world's record of the query,
 *  as `forEach` hands it. */
function rayModel(this: SurfaceWalk, model: Model) {
  if (testOne(this, model, this.best.ray!.options)) eachWorld(this, rayInto, rayMeets, rayWorld)
}

/** The answer of the ray `query` once `walk` is done: its best hit, `null` for none. */
function bestHit(walk: SurfaceWalk, { origin: o, direction: d }: RayQuery): SurfaceHit | null {
  const { best } = walk,
    held = best.held
  if (!held) return null
  const tile = held.tiles[best.tile],
    t = reached[0]
  const hit: SurfaceHit = {
    object: best.model!,
    point: new Vector3(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t),
    normal: normalOf(walk),
    distance: t,
    triangle: tile.first + tile.tree.ranks[best.slot],
    node: tile.node,
    material: tile.material,
  }
  // A copy's rank where a copy was hit; a placement's answer names none, as `world.raycast`'s.
  if (best.index !== OWN) hit.instanceId = best.index
  return hit
}

/**
 * The nearest triangle of the surfaces the scene's models hold the ray meets, at once (`world.raycastNow`): each model
 * tested (`testOne`) at each of its worlds (`eachWorld`) — a model's instances at each copy drawn,
 * found by the boxes of their index (`copyIndex.ts`) —, either face, within the reach; `null` for
 * none. The ray is checked at its door (`rayQuery`) and taken into each world's frame, its
 * parameter kept: no rounding of a hit's distance by a scale. Cost: per model, a box test — for a
 * model's instances, the index's nodes and copies whose boxes the ray meets before the best hit —;
 * per tile its box meets, a walk of its tree. The walk makes nothing — no record a model, a copy or
 * a tile —, its records the world's own (`walk`, written over): what is made is the answer. No model
 * is held past the query, one that throws — a page's getter, its `_collides` — included.
 */
export function raycastNow(models: Models, query: RayQuery, walk: SurfaceWalk): SurfaceHit | null {
  const { best } = walk
  best.ray = query
  reached[0] = query.reach
  best.index = OWN
  best.tile = best.slot = -1
  try {
    models.forEach(rayModel, walk)
    return bestHit(walk, query)
  } finally {
    forgetTested(walk)
    best.ray = best.model = best.held = undefined
  }
}
