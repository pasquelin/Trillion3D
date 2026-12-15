import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { resolveCameraWorld } from '../../camera/world.ts'
import type { createBodySlots } from './bodySlots.ts'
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

/** A walk made once by its owner (`bodiesNear`). */
export const nearWalk = (): NearWalk => ({
  out: new Float32Array(0),
  velocity: new Float32Array(0),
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
 * The bodies that move and reach within `r` metres of `(x, z)` along the ground, written into `out`
 * as `NEAR_BODY_FLOATS` numbers each — `x, y, z`, the radius of the sphere about its origin its
 * shape lies within (`reachOf`, cached when its slot was claimed), its velocity along x and z —, as
 * many as `out` holds from row `at`; the count written so far. The possessed character first, its capsule's lower sphere — the
 * part of it the ground meets —, then each page's dynamic or kinematic mesh, then each compiled
 * model's body moving its node; each where it is drawn now, its velocity the one its last step
 * left (zero asleep). A static body, a soft body and a ragdoll's part are not listed. Reads typed
 * arrays and the nodes' poses alone: nothing allocated.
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
    const type = mesh.physics.type
    if (type !== 'dynamic' && type !== 'kinematic') continue
    const { position } = mesh,
      v = i * 6
    writeNear(
      walk,
      position.x,
      position.y,
      position.z,
      owner.reach ?? 0,
      velocity[v],
      velocity[v + 2],
    )
  }
  slots.nested.forEach(writeNested, walk)
  return walk.n
}
