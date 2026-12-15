import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { length2, length3 } from '../../../../math/src/vector/vector.ts'
import { resolveCameraWorld } from '../../camera/world.ts'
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
}

/** What a walk and the sources hold between two calls: nothing of the caller's. */
const NONE = new Float32Array(0)

/** A walk made once by its owner (`bodiesNear`). */
export const nearWalk = (): NearWalk => ({
  out: NONE,
  velocity: NONE,
  ...{ x: 0, z: 0, r: 0, n: 0 },
})

/** Whether a body at `(x, z)` reaching `reach` reaches within `walk.r` of `(walk.x, walk.z)`. */
function reaches(walk: NearWalk, x: number, z: number, reach: number) {
  const dx = x - walk.x,
    dz = z - walk.z,
    within = walk.r + reach
  return dx * dx + dz * dz <= within * within
}

/** Writes one body into `walk.out` where it reaches (`reaches`) and room is left. */
function writeNear(
  walk: NearWalk,
  x: number,
  y: number,
  z: number,
  reach: number,
  vx: number,
  vz: number,
) {
  if (reaches(walk, x, z, reach)) walk.n = writeNearRow(walk.out, walk.n, x, y, z, reach, vx, vz)
}

/** A compiled model's body moving its node, at `slot`, written into the walk it is told as its
 *  `this` (`bodiesNear`). */
function writeNested(this: NearWalk, moves: { node: Object3D; reach: number }, slot: number) {
  if ((this.n + 1) * NEAR_BODY_FLOATS > this.out.length) return
  // Its translation alone, read off its world matrix: no decomposition.
  const w = resolveCameraWorld(moves.node).matrixWorld.elements,
    v = slot * 6
  writeNear(this, w[12], w[13], w[14], moves.reach, this.velocity[v], this.velocity[v + 2])
}

/**
 * A page's moving mesh held by `owner`, in slot `slot`, written into `walk` where it reaches: where
 * it is drawn in the world, under a group as directly under the scene. Its box (`extentOf`), turned
 * as its node is — off its origin where its shape is, a mast whose origin is at its foot standing
 * over it —, says where it stands along the ground, how wide — its radius, never past the sphere
 * its shape lies within (`reachOf`) — and how low it reaches: the row's centre at the box's middle,
 * lowered to that radius above its lowest point, so a tall body pushes the blades at its foot by its
 * own width.
 */
function writeMesh(
  walk: NearWalk,
  mesh: Object3D,
  owner: Extract<SlotOwner, { mesh: unknown }>,
  slot: number,
) {
  if ((walk.n + 1) * NEAR_BODY_FLOATS > walk.out.length) return
  const w = resolveCameraWorld(mesh).matrixWorld.elements,
    v = slot * 6,
    reach = owner.reach ?? 0,
    e = owner.extent
  // Out of reach by the sphere it lies within, out of reach by the narrower width too.
  if (!reaches(walk, w[12], w[14], reach)) return
  let radius = reach,
    x = w[12],
    y = w[13],
    z = w[14]
  if (e) {
    // The rotation's columns, each over its scale: the box is at its world scale already.
    const sx = length3(w[0], w[1], w[2]),
      sy = length3(w[4], w[5], w[6]),
      sz = length3(w[8], w[9], w[10])
    const ix = sx > 0 ? 1 / sx : 0,
      iy = sy > 0 ? 1 / sy : 0,
      iz = sz > 0 ? 1 / sz : 0
    // Its middle and half sides along its own axes, each over its axis' scale.
    const cx = (e[0] + e[3]) * 0.5 * ix,
      cy = (e[1] + e[4]) * 0.5 * iy,
      cz = (e[2] + e[5]) * 0.5 * iz,
      ax = (e[3] - e[0]) * 0.5 * ix,
      ay = (e[4] - e[1]) * 0.5 * iy,
      az = (e[5] - e[2]) * 0.5 * iz
    const ex = Math.abs(w[0]) * ax + Math.abs(w[4]) * ay + Math.abs(w[8]) * az,
      ey = Math.abs(w[1]) * ax + Math.abs(w[5]) * ay + Math.abs(w[9]) * az,
      ez = Math.abs(w[2]) * ax + Math.abs(w[6]) * ay + Math.abs(w[10]) * az
    x += w[0] * cx + w[4] * cy + w[8] * cz
    y += w[1] * cx + w[5] * cy + w[9] * cz
    z += w[2] * cx + w[6] * cy + w[10] * cz
    radius = Math.min(reach, length2(ex, ez))
    y -= Math.max(0, ey - radius)
  }
  writeNear(walk, x, y, z, radius, walk.velocity[v], walk.velocity[v + 2])
}

/**
 * The bodies that move and reach within `r` metres of `(x, z)` along the ground, written into `out`
 * as `NEAR_BODY_FLOATS` numbers each — `x, y, z`, a radius, its velocity along x and z —, as many
 * as `out` holds from row `at`; the count written so far. The possessed character first, its
 * capsule's lower sphere — the part of it the ground meets —, then each page's dynamic or kinematic
 * mesh by the width it stands along the ground (`writeMesh`), then each compiled model's body moving
 * its node, the sphere its shape lies within; each where it is drawn now, its velocity the one its
 * last step left (zero asleep). A static body, a soft body and a ragdoll's part are not listed, nor
 * a mesh whose `physics` was taken off since its body was made: its type is the one it was made
 * with. Reads typed arrays and the nodes' poses alone: nothing allocated, nothing of the caller's
 * kept past the call.
 */
export function bodiesNear(
  sources: NearSources,
  walk: NearWalk,
  x: number,
  z: number,
  r: number,
  out: Float32Array,
  at = 0,
) {
  const { slots, velocity, character } = sources
  walk.out = out
  walk.velocity = velocity
  walk.x = x
  walk.z = z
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
  return (x: number, z: number, r: number, out: Float32Array, at = 0) => {
    near.velocity = state.velocity
    near.character = port.body
    const n = bodiesNear(near, walk, x, z, r, out, at)
    near.velocity = NONE
    near.character = null
    return n
  }
}
