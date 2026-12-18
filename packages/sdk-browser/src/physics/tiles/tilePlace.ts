import type { ModelCollides } from '../../session/world/models/loadedModel.ts'
import type {
  CookedInstance,
  CookedPhysics,
  CookedTile,
} from '../../../../sdk-core/src/physics/cooked.ts'
import { boxTransform } from '../../../../math/src/geometry/box.ts'
import { boxPointDistance } from '../../../../math/src/geometry/boxDistance.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { isLoadedModel } from '../../../../sdk-core/src/world/object/instances.ts'
import type { createBodySlots } from '../bodies/bodySlots.ts'
import type { SharedShape, SharedShapes } from '../sharedShapes.ts'
import type { NodeMove } from '../cooked/cookedBodies.ts'
import { resolveCameraWorld } from '../../camera/world.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { selectByKey } from '../../../../math/src/select.ts'
import { keepRadius } from '../../geometry/partition/reach.ts'

/** A compiled model as the streamer reads it (`LoadedModel`): whether it collides, where its files
 *  are, the graph node of a source node (`_graphNodeAt`), its scene node, the nodes below it and
 *  its radius (`_nodeAt`), where it numbers them, and which of its nodes collide now (`_collides`,
 *  none for a model with no partition and no node set aside: all of it collides). */
export type Model = Object3D & {
  isLoadedModel: true
  /** `false`: decoration, its cook neither read nor made (`LoadedModel.collision`). */
  collision?: boolean
  record: { base: string }
  _graphNodeAt?(index: number): Object3D | null
  _nodeAt?(index: number): ModelNode | null
  _collides?(): ModelCollides | null
  /** Whether source node `index` draws a mesh bent by a skin (`drawsThroughSkin`). */
  _skinned?(index: number): boolean
}
/** A source node of a model: its scene node, the source indices below it, its drawn radius, and
 *  the box it draws in its own frame (`graphSubtree`), if read. */
export type ModelNode = {
  node: Object3D
  indices: number[]
  radius: number
  box?: ArrayLike<number>
}
export const isModel: (node: Object3D) => node is Model = isLoadedModel

/** One cooked tile placed by one instance: its world box, and whether its body is in. */
export interface Placed {
  model: Model
  instance: CookedInstance
  /** Its tile, shared by every placement of it in the session. */
  shape: TileShape
  /** The glTF material of every triangle the tile holds, `-1` for none: its collider's. */
  material: number
  /** Its world box, six values (`boxTransform`). */
  box: Float64Array
  /** The body's engine id once resident, -1 while out. */
  id: number
  /** How near the last update wanted it (`wantedNear`). */
  near: number
  /** Out for good, its model gone or its tile or body refused: no body is built for it since,
   *  and its opening drops it. */
  out: boolean
}

/** A cooked tile as the session shares it (`../sharedShapes.ts`), its manifest entry beside, and the
 *  marks an update leaves on it (`tileSchedule.ts`): how near its nearest wanted placement is, the
 *  update that saw it wanted, the one that gave a placement of it a body, the one that counted
 *  its bytes against the share, and the one that keeps it, a placement of it let in; and the
 *  first `waits` of `waiting`, its placements that update let in waiting for its restore. */
export type TileShape = SharedShape & {
  tile: CookedTile
  near: number
  seen: number
  slotted: number
  counted: number
  kept: number
  waiting: Placed[]
  waits: number
}

const nearOf = (p: Placed) => p.near
/** Rearranges `list[0, count)` so its first `k` are its `k` nearest, in no order. */
export const selectNearest = (list: Placed[], count: number, k: number) =>
  k > 0 && selectByKey(list, nearOf, 0, count, k - 1)

/** Seconds of travel a moving body's tiles are loaded ahead of it. */
const LOOKAHEAD_S = 1

const place = new Matrix4(),
  local = new Matrix4(),
  position = new Vector3(),
  turn = new Quaternion(),
  size = new Vector3()
/** What `tilePose` answers: the scratch above, one object for every call. */
const posed = { place, position: position.elements, quaternion: turn.elements, scale: size }

/** The absolute URL of the cooked object `url` names beside `model`'s manifest. */
export const cookedHref = (model: Model, url: string) => new URL(url, model.record.base).href

/** Each cooked tile of `cooked` placed by each instance of its collider in `model`, out, its shape
 *  held from `shapes` (`SharedShapes`) by every placement of it: once per tile, by their count,
 *  once every placement is read — a file that throws holds nothing. An instance a node drawing
 *  through a skin placed — its skin at rest, which a cook made before a skinned model's collision
 *  was its ragdoll held as ground — places none: a skinned model collides by its ragdoll alone, whatever cooked its file. */
export function placedOf(
  model: Model,
  cooked: CookedPhysics,
  shapes: Pick<SharedShapes, 'hold'>,
): Placed[] {
  const placed: Placed[] = [],
    byTile = new Map<CookedTile, { href: string; placed: Placed[] }>()
  for (const instance of cooked.instances) {
    if (model._skinned?.(instance.node)) continue
    const { tiles, material } = cooked.colliders[instance.collider]
    for (const tile of tiles) {
      // Its shape set below, once every placement is read.
      const p = {
        model,
        instance,
        material: material ?? -1,
        box: new Float64Array(6),
        id: -1,
        near: Infinity,
        out: false,
      } as Placed
      locate(p, tile)
      placed.push(p)
      const of = byTile.get(tile)
      if (of) of.placed.push(p)
      else byTile.set(tile, { href: cookedHref(model, tile.url), placed: [p] })
    }
  }
  for (const [tile, { href, placed: on }] of byTile) {
    const marks = { tile, near: Infinity, seen: -1, slotted: -1, counted: -1, kept: -1, waits: 0 }
    const shape = shapes.hold('tile', href, tile.bytes, { ...marks, waiting: [] }, on.length)
    for (const p of on) p.shape = shape
  }
  return placed
}

/** A tile's — or a cooked soft body's — world pose: `model`'s world matrix times its placement
 *  `instance`, as position, turn, scale (scratch shared by every caller, the answer included: read
 *  them at once). */
export function tilePose(model: Model, instance: Omit<CookedInstance, 'collider'>) {
  writeOver(position.elements, instance.position)
  writeOver(turn.elements, instance.rotation)
  writeOver(size.elements, instance.scale)
  local.compose(position, turn, size)
  place
    .multiplyMatrices(resolveCameraWorld(model).matrixWorld, local)
    .decompose(position, turn, size)
  return posed
}

/** `to` written with `from`'s first numbers in place, as a vector's `set` writes them but telling
 *  no owner — the scratch has none —: numbers handed one by one to a call the optimiser keeps apart
 *  are boxed, a move after another. */
function writeOver(to: Float64Array, from: ArrayLike<number>) {
  for (let i = 0; i < to.length; i++) to[i] = from[i]
}

/** Places a tile's world box from its pose. */
export function locate(p: Placed, tile = p.shape.tile) {
  boxTransform(p.box, 0, tile.bounds, 0, tilePose(p.model, p.instance).place.elements)
}

/** No velocities: what a walk reads before its first (`moversWalk`). */
const NO_VELOCITY: Float32Array = new Float32Array(0)

/** Where the moving bodies want ground, as `moversOf` writes it: the list (`x, y, z, reach` a body,
 *  over its front), the velocities by slot it read, the count so far. Its owner's, made once with
 *  it (`moversWalk`): the nested bodies' walk reads it as its `this`, so a frame makes no pair,
 *  iterator nor closure, and no module holds a list past the walk. */
export type MoversWalk = { readonly out: number[]; velocity: Float32Array; n: number }

/** A walk writing over `out` (`MoversWalk`), made once by its owner. */
export const moversWalk = (out: number[] = []): MoversWalk => ({
  out,
  velocity: NO_VELOCITY,
  n: 0,
})

/**
 * Where each moving body wants ground: `x, y, z, reach` per dynamic body — a page's mesh, or a
 * compiled model's body moving its node (`nested`, its `velocity` by slot) —, the reach the one
 * its slot cached when it was claimed (`reachOf`) plus the way it travels in `LOOKAHEAD_S`
 * seconds; written over the front of `walk.out`, whose values it returns the count of.
 */
export function moversOf(
  slots: Pick<ReturnType<typeof createBodySlots>, 'meshes' | 'nested' | 'at'>,
  velocity: Float32Array,
  walk: MoversWalk,
) {
  const { meshes, nested } = slots,
    { out } = walk
  let n = 0
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i],
      owner = slots.at(i)
    if (!mesh || mesh.physics.type !== 'dynamic' || !owner || !('mesh' in owner)) continue
    const v = mesh.physics.velocity
    out[n++] = mesh.position.x
    out[n++] = mesh.position.y
    out[n++] = mesh.position.z
    out[n++] = (owner.reach ?? 0) + length3(v.x, v.y, v.z) * LOOKAHEAD_S
  }
  walk.velocity = velocity
  walk.n = n
  nested.forEach(writeNested, walk)
  return walk.n
}

/** A compiled model's body moving its node, at `slot`, written into the walk it is told as its
 *  `this` (`moversOf`): around its node's origin, as far as its drawn radius, or the sphere about
 *  that origin its box lies within (`NodeMove.within`) where it reaches farther — a mast whose
 *  origin is at its foot wants ground under its tip, lying, 20 m off. */
function writeNested(this: MoversWalk, moves: NodeMove, slot: number) {
  const { out, velocity } = this,
    at = worldPoseOf(moves.node).position,
    v = slot * 6,
    reach = Math.max(moves.reach, moves.within)
  out[this.n++] = at[0]
  out[this.n++] = at[1]
  out[this.n++] = at[2]
  out[this.n++] = reach + length3(velocity[v], velocity[v + 1], velocity[v + 2]) * LOOKAHEAD_S
}

/**
 * Whether tile `p` is wanted, and how near, written to `near[0]` when it is: 0 within reach of a
 * moving body of the first `count` values of `movers` (`moversOf`), else its distance to `eye`
 * within `range`; a resident tile as far as the keep sphere of each reach (`keepRadius`), the one
 * rule a streamed cell leaves by, so one at the edge of a reach is not loaded and released every
 * frame. Nothing is boxed at a placement: each reach taken where it is compared — a call through a
 * value of two functions is not inlined and boxes the number it takes and the one it gives —, and
 * the distance written to a typed scratch, where a returned one is boxed; the placement's own
 * `near` is its caller's to write.
 */
export function wantedNear(
  p: Placed,
  eye: ArrayLike<number>,
  range: number,
  movers: number[],
  count: number,
  near: Float64Array,
) {
  const kept = p.id >= 0
  for (let m = 0; m < count; m += 4) {
    const reach = movers[m + 3]
    if (
      boxPointDistance(p.box, 0, movers[m], movers[m + 1], movers[m + 2]) <=
      (kept ? keepRadius(reach) : reach)
    ) {
      near[0] = 0
      return true
    }
  }
  const distance = boxPointDistance(p.box, 0, eye[0], eye[1], eye[2])
  // Past the range, or no finite distance (an infinite or NaN box or eye): not wanted.
  if (!(distance <= (kept ? keepRadius(range) : range) && distance < Infinity)) return false
  near[0] = distance
  return true
}
