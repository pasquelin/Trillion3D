import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { RAGDOLL_EVENTS } from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import type { Clip } from '../../../../sdk-core/src/world/animation/clip.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { ragdollWorld } from './ragdoll.fixture.ts'
import type { Ragdoll, RagdollReflexes } from './ragdollTypes.ts'

/** Every reflex off: a ragdoll driven as plainly as before them. */
export const NO_REFLEXES: RagdollReflexes = {
  balance: 0,
  brace: 0,
  protectHead: 0,
  writhe: 0,
  getUp: 0,
  stagger: 0,
  teeter: 0,
  overWall: 0,
  windmill: 0,
}

type World = Awaited<ReturnType<typeof ragdollWorld>>

/** The height of part `k`'s lowest point, its capsule as it stands now (the model at scale 1). */
function lowestOf(ragdoll: Ragdoll, k: number) {
  const part = ragdoll.asset.parts[k],
    at = ragdoll.parts[k]
  const axis = new Vector3(0, 1, 0)
    .applyQuaternion(new Quaternion(...part.rotation))
    .applyQuaternion(at.quaternion)
  const centre = new Vector3(...part.center).applyQuaternion(at.quaternion).add(at.position)
  return centre.y - Math.abs(axis.y) * part.halfHeight - part.radius
}

/** The least and the most a part's mass is of its parent's once Jolt evens them. */
const MASS_RATIO = [0.8, 1.2] as const

/** Each part's mass as the module runs `asset`'s, kg — evened along the chain from its root
 *  (`RagdollSettings::Stabilize`): its ratio to the root's the product of each part-to-parent
 *  ratio along its chain, each held within `MASS_RATIO`, the total mass kept. */
export function evenedMasses(asset: RagdollAsset) {
  const { parts } = asset
  const ratios = parts.map(() => 1)
  parts.forEach((part, k) => {
    if (part.parent < 0) return
    const ratio = part.mass / parts[part.parent].mass
    ratios[k] = ratios[part.parent] * Math.min(Math.max(ratio, MASS_RATIO[0]), MASS_RATIO[1])
  })
  const total = parts.reduce((sum, part) => sum + part.mass, 0)
  const unit = total / ratios.reduce((sum, ratio) => sum + ratio, 0)
  return ratios.map((ratio) => ratio * unit)
}

/** `ragdoll`'s centre of mass now: its parts' capsule centres, weighed by their masses as the
 *  module runs them (`evenedMasses`) — its velocity times its mass is the body's momentum. */
export function centreOf(ragdoll: Ragdoll) {
  const { asset } = ragdoll
  const masses = evenedMasses(asset)
  const sum = new Vector3()
  let mass = 0
  asset.parts.forEach((part, k) => {
    const { position, quaternion } = ragdoll.parts[k]
    const centre = new Vector3(...part.center).applyQuaternion(quaternion).add(position)
    sum.addScaledVector(centre, masses[k])
    mass += masses[k]
  })
  return sum.multiplyScalar(1 / mass)
}

/** Runs `frames` frames of `world`; returns the frame each part of `ragdoll` first came within
 *  `touch` metres of the ground (Infinity: never), and its lowest height at the frame the part of
 *  rank `at` first did. */
export function contactsOver(world: World, ragdoll: Ragdoll, frames: number, at = 0, touch = 0.01) {
  const first = ragdoll.parts.map(() => Infinity)
  let heights: number[] = []
  for (let f = 0; f < frames; f++) {
    world.run(1)
    ragdoll.parts.forEach((_, k) => {
      if (first[k] === Infinity && lowestOf(ragdoll, k) <= touch) first[k] = f
    })
    if (first[at] === f) heights = ragdoll.parts.map((_, k) => lowestOf(ragdoll, k))
  }
  return { first, heights }
}

/** Shoves `ragdoll`'s trunk along `way` by `impulse` N·s, shared by its pelvis, spine and chest. */
export function shove(ragdoll: Ragdoll, way: readonly [number, number, number], impulse: number) {
  const share = impulse / 3
  for (const role of ['pelvis', 'spine', 'chest'] as const)
    ragdoll.hit(ragdoll.part(role).position, {
      x: way[0] * share,
      y: way[1] * share,
      z: way[2] * share,
    })
}

/** Every event `ragdoll` tells, in order, as they come. */
export function heard(ragdoll: Ragdoll) {
  const told: string[] = []
  for (const event of RAGDOLL_EVENTS) ragdoll.on(event, () => told.push(event))
  return told
}

/** A clip of `seconds` that holds node `name` turned `turn` — or turns it on to `end` by its end. */
export function holdClip(
  name: string,
  turn: readonly number[],
  seconds: number,
  end: readonly number[] = turn,
): Clip {
  const values = new Float32Array([...turn, ...end])
  const track = { name: `${name}.quaternion`, kind: 'quaternion' as const }
  return {
    name,
    duration: seconds,
    tracks: [{ ...track, times: new Float32Array([0, seconds]), values }],
  }
}

/** The FNV-1a digest of every part's frame of `ragdolls`, by their float bits, folded into `hash`. */
export function foldPoses(ragdolls: readonly Ragdoll[], hash: number) {
  const floats = new Float32Array(7),
    words = new Uint32Array(floats.buffer)
  for (const { parts } of ragdolls)
    for (const { position, quaternion } of parts) {
      floats.set(position.elements, 0)
      floats.set(quaternion.elements, 3)
      for (const word of words) hash = Math.imul(hash ^ word, 16777619) >>> 0
    }
  return hash
}
