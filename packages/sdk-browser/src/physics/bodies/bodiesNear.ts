import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { length2, length3 } from '../../../../math/src/vector/vector.ts'
import { resolveCameraWorld } from '../../camera/world.ts'
import type { NodeMove } from '../cooked/cookedBodies.ts'
import type { BodyExtent } from './bodyFrame.ts'
import type { createBodySlots, SlotOwner } from './bodySlots.ts'
import {
  NEAR_BODY_FLOATS,
  writeNearCharacter,
  writeNearRow,
  type NearCharacter,
} from './nearBody.ts'

/** What `bodiesNear` reads: the slots, the velocities by slot (6 numbers a slot, linear first, as a
 *  step left them, zero asleep), the character, if one is in hand. */
export type NearSources = {
  readonly slots: Pick<ReturnType<typeof createBodySlots>, 'meshes' | 'nested' | 'at'>
  velocity: Float32Array
  character: NearCharacter | null
}

/** The query `bodiesNear` writes through, its owner's, made once: the nested bodies' walk reads it
 *  as its `this`, so a frame makes no closure. */
type NearWalk = {
  out: Float32Array
  velocity: Float32Array
  x: number
  z: number
  r: number
  n: number
  /** The radius about its origin the body `writeBox` reads next lies within: set on the walk, not
   *  given as an argument, so a call that is not inlined boxes no number. */
  reach: number
  /** The world scale, signed, the body `writeBox` reads next was made at, its box stretched by
   *  it (`BodyExtent`): what says which of its node's axes a mirror turned. Set as `reach` is. */
  scale: readonly number[]
}

/** What a walk and the sources hold between two calls: nothing of the caller's. */
const NONE = new Float32Array(0)

/** A body made at no mirror: a page's mesh with no scale held, and a walk between two bodies. */
const UNMIRRORED: readonly number[] = [1, 1, 1]

/** @internal A walk made once by its owner (`bodiesNear`). */
export const nearWalk = (): NearWalk => ({
  out: NONE,
  velocity: NONE,
  ...{ x: 0, z: 0, r: 0, n: 0, reach: 0, scale: UNMIRRORED },
})

/** Whether a body at `(x, z)` reaching `reach` reaches within `walk.r` of `(walk.x, walk.z)`. */
function reaches(walk: NearWalk, x: number, z: number, reach: number) {
  const dx = x - walk.x,
    dz = z - walk.z,
    within = walk.r + reach
  return dx * dx + dz * dz <= within * within
}

/**
 * A moving body drawn by world matrix `w`, in slot `slot`, written into `walk` where it reaches —
 * past the room left, nothing —: out of reach by `walk.reach`, the radius about its origin it lies
 * within, it is not read further. Its box `e` (`BodyExtent`), turned as its node is — off its
 * origin where its shape is, a mast whose origin is at its foot standing over it —, says where it
 * stands along the ground, how wide — its radius, never past that reach — and how low it reaches:
 * the row's centre at the box's middle, lowered to that radius above its lowest point, so a tall
 * body pushes the blades at its foot by its own width. No box: its origin, by that reach.
 */
function writeBox(walk: NearWalk, w: ArrayLike<number>, e: BodyExtent | undefined, slot: number) {
  if ((walk.n + 1) * NEAR_BODY_FLOATS > walk.out.length) return
  const reach = walk.reach
  // Out of reach by the sphere it lies within, out of reach by the narrower width too.
  if (!reaches(walk, w[12], w[14], reach)) return
  const v = slot * 6
  let radius = reach,
    x = w[12],
    y = w[13],
    z = w[14]
  if (e) {
    // The rotation's columns, each over its scale, signed as the body was made: the box is at
    // its world scale already, a mirrored axis' bounds turned by it, as the column is.
    const s = walk.scale,
      sx = Math.sign(s[0]) * length3(w[0], w[1], w[2]),
      sy = Math.sign(s[1]) * length3(w[4], w[5], w[6]),
      sz = Math.sign(s[2]) * length3(w[8], w[9], w[10])
    // Halves over each axis' scale: its middle and half sides along its own axes.
    const ix = sx !== 0 ? 0.5 / sx : 0,
      iy = sy !== 0 ? 0.5 / sy : 0,
      iz = sz !== 0 ? 0.5 / sz : 0
    const cx = (e[0] + e[3]) * ix,
      cy = (e[1] + e[4]) * iy,
      cz = (e[2] + e[5]) * iz,
      ax = (e[3] - e[0]) * Math.abs(ix),
      ay = (e[4] - e[1]) * Math.abs(iy),
      az = (e[5] - e[2]) * Math.abs(iz)
    const ex = Math.abs(w[0]) * ax + Math.abs(w[4]) * ay + Math.abs(w[8]) * az,
      ey = Math.abs(w[1]) * ax + Math.abs(w[5]) * ay + Math.abs(w[9]) * az,
      ez = Math.abs(w[2]) * ax + Math.abs(w[6]) * ay + Math.abs(w[10]) * az
    x += w[0] * cx + w[4] * cy + w[8] * cz
    y += w[1] * cx + w[5] * cy + w[9] * cz
    z += w[2] * cx + w[6] * cy + w[10] * cz
    radius = Math.min(reach, length2(ex, ez))
    y -= Math.max(0, ey - radius)
  }
  if (reaches(walk, x, z, radius))
    walk.n = writeNearRow(walk.out, walk.n, x, y, z, radius, walk.velocity[v], walk.velocity[v + 2])
}

/** A compiled model's body moving its node, at `slot`, written into the walk it is told as its
 *  `this` (`bodiesNear`) by the box its slot cached (`NodeMove`, `writeBox`): where its node is
 *  drawn, under its model as any node. */
function writeNested(this: NearWalk, moves: NodeMove, slot: number) {
  const w = resolveCameraWorld(moves.node).matrixWorld.elements
  this.reach = moves.within
  this.scale = moves.scale
  writeBox(this, w, moves.extent, slot)
  this.scale = UNMIRRORED
}

/** A page's moving mesh held by `owner`, in slot `slot`, written into `walk` where it reaches
 *  (`writeBox`): where it is drawn in the world, under a group as directly under the scene, by
 *  the box its slot cached (`extentOf`) within the sphere its shape lies within (`reachOf`). */
function writeMesh(
  walk: NearWalk,
  mesh: Object3D,
  owner: Extract<SlotOwner, { mesh: unknown }>,
  slot: number,
) {
  const w = resolveCameraWorld(mesh).matrixWorld.elements
  walk.reach = owner.reach ?? 0
  walk.scale = owner.scale ?? UNMIRRORED
  writeBox(walk, w, owner.extent, slot)
  walk.scale = UNMIRRORED
}

/**
 * The bodies that move and reach within `r` metres of `eye` along the ground (x at 0, z at 2, read
 * in place: a number handed to a call is boxed by it, at each image), written into `out`
 * as `NEAR_BODY_FLOATS` numbers each — `x, y, z`, a radius, its velocity along x and z —, as many
 * as `out` holds from row `at`; the count written so far. The possessed character first, its
 * capsule's lower sphere — the part of it the ground meets —, then each page's dynamic or kinematic
 * mesh, then each compiled model's body moving its node, each by the width it stands along the
 * ground (`writeBox`); each where it is drawn now, its velocity the one its last step left (zero
 * asleep). A static body, a soft body and a ragdoll's part are not listed, nor a mesh whose
 * `physics` was taken off since its body was made: its type is the one it was made with. Reads
 * typed arrays and the nodes' poses alone: nothing allocated, nothing of the caller's kept past
 * the call.
 *  @internal */
export function bodiesNear(
  sources: NearSources,
  walk: NearWalk,
  eye: ArrayLike<number>,
  r: number,
  out: Float32Array,
  at = 0,
) {
  const { slots, velocity, character } = sources
  walk.out = out
  walk.velocity = velocity
  walk.x = eye[0]!
  walk.z = eye[2]!
  walk.r = r
  walk.n = at
  if (
    character &&
    reaches(walk, character.feet[0], character.feet[2], character.settings.capsuleRadius)
  )
    walk.n = writeNearCharacter(out, walk.n, character)
  const { meshes } = slots
  for (let i = 0; i < meshes.length && walk.n * NEAR_BODY_FLOATS < out.length; i++) {
    const mesh = meshes[i],
      owner = slots.at(i)
    if (!mesh || !owner || !('mesh' in owner)) continue
    // The type its body was made with: the mesh's `physics` may be gone since (a page's hook
    // took it off this frame), its slot let go at the next.
    const type = owner.physics.type
    if (type === 'dynamic' || type === 'kinematic') writeMesh(walk, mesh, owner, i)
  }
  slots.nested.forEach(writeNested, walk)
  walk.out = NONE
  walk.velocity = NONE
  return walk.n
}

/**
 * The query a physics session answers `bodiesNear` with, made once: its slots, the velocities
 * `state` holds at each call — the array swapped while the page's per-step hooks lag the reads
 * (`poses.lag`) — and the character its port holds at each call; none of them, nor the caller's
 * `out`, kept past the call, so a character let go or an array swapped is not held by it.
 */
export function createNearQuery(
  slots: NearSources['slots'],
  state: { readonly velocity: Float32Array },
  port: { readonly body: NearCharacter | null },
) {
  const near: NearSources = { slots, velocity: NONE, character: null }
  const walk = nearWalk()
  return (eye: ArrayLike<number>, r: number, out: Float32Array, at = 0) => {
    near.velocity = state.velocity
    near.character = port.body
    const n = bodiesNear(near, walk, eye, r, out, at)
    near.velocity = NONE
    near.character = null
    return n
  }
}
