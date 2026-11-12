/**
 * The standing body as its module reads it (`ragdollReflexes.h` law 1): its centre of mass from
 * its parts' masses as Jolt runs them (`evenedMasses`), its velocity and its capture point from
 * it, and its soles' steps: when one leaves the ground and when it comes back down; and the
 * humanoid stood in the scene a row of the catalogue is shown in (`staged`), and that showing
 * frame by frame (`seen`).
 * Lengths in metres, a frame one fixed step.
 */
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import {
  ragdollBehaviour,
  type RagdollBehaviour,
  type RagdollBehaviourId,
  type RagdollNeed,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  centreOf,
  HUMANOID,
  lowestOf,
  made,
  personJoints,
  STEP,
  withHands,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { evenedMasses } from './ragdollReflexes.fixture.ts'
import type { Ragdoll, RagdollPerformParams } from './ragdollTypes.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'

/** Gravity, m/s². */
export const G = 9.81
/** The least height over the ground a capture point's pendulum is read at, metres. */
const LEAST_HEIGHT = 0.05

/** `ragdoll`'s centre of mass now, its parts' capsule centres weighed by `masses`. */
export function massCentre(ragdoll: Ragdoll, masses: readonly number[]) {
  const sum = new Vector3()
  let mass = 0
  masses.forEach((m, k) => {
    sum.addScaledVector(centreOf(ragdoll, k), m)
    mass += m
  })
  return sum.multiplyScalar(1 / mass)
}

/**
 * Follows `ragdoll`'s centre of mass as its module weighs it (`evenedMasses`): `read()` after each
 * frame takes the centre and its velocity over that frame; `capture(ground)` is the capture point
 * across up, ξ = c + v / ω with ω = √(G / h), h the centre's height over `ground`.
 */
export function motionOf(ragdoll: Ragdoll) {
  const masses = evenedMasses(ragdoll.asset)
  const centre = massCentre(ragdoll, masses),
    velocity = new Vector3()
  return {
    masses,
    centre,
    velocity,
    read() {
      const now = massCentre(ragdoll, masses)
      velocity
        .copy(now)
        .sub(centre)
        .multiplyScalar(1 / STEP)
      centre.copy(now)
    },
    capture(ground: number) {
      const omega = Math.sqrt(G / Math.max(centre.y - ground, LEAST_HEIGHT))
      return new Vector3(centre.x + velocity.x / omega, ground, centre.z + velocity.z / omega)
    },
    /** Its centre's speed across up now, m/s. */
    across: () => Math.hypot(velocity.x, velocity.z),
  }
}

/** The parts `ragdoll` stands on, left then right: its feet, else its calves. */
export function solesOf(ragdoll: Ragdoll) {
  const { parts } = ragdoll.asset
  return ([-1, 1] as const).map((side) => {
    const foot = parts.findIndex((p) => p.role === 'foot' && p.side === side)
    return foot >= 0 ? foot : parts.findIndex((p) => p.role === 'calf' && p.side === side)
  })
}

/** How high over the ground a sole is up — a step on its way —, and how near the ground it is
 *  down again, metres. */
export const LIFT = 0.02
export const TOUCH = 0.01

/** A sole's step: its part's rank, the frames it went up and came back down (none: still up),
 *  and its capsule's centre then. */
export interface SoleStep {
  sole: number
  up: number
  from: Vector3
  down?: number
  to?: Vector3
}

/** The height `ragdoll`'s soles stand at now, metres: the lower one's lowest point — as far over
 *  the ground as its animation holds them. */
export const solesHeight = (ragdoll: Ragdoll) =>
  minOf(solesOf(ragdoll).map((k) => lowestOf(ragdoll, k)))

/**
 * Follows `ragdoll`'s soles from the height they stand at, `ground` (`solesHeight`, read as it
 * stands): `read(frame)` after each frame. A step is a sole's lowest point up past `LIFT` over
 * that height, then back within `TOUCH` of it; one that falls past it never comes down on it.
 */
export function stepsOf(ragdoll: Ragdoll, ground: number) {
  const soles = solesOf(ragdoll)
  const steps: SoleStep[] = []
  const open: (SoleStep | null)[] = soles.map(() => null)
  return {
    soles,
    steps,
    read(frame: number) {
      soles.forEach((k, s) => {
        const height = lowestOf(ragdoll, k) - ground,
          step = open[s]
        if (!step && height > LIFT) {
          const up: SoleStep = { sole: k, up: frame, from: centreOf(ragdoll, k) }
          steps.push(up)
          open[s] = up
        } else if (step && Math.abs(height) < TOUCH) {
          step.down = frame
          step.to = centreOf(ragdoll, k)
          open[s] = null
        }
      })
    },
  }
}

/** The angle, radians, between level and the long axis of part `k`'s capsule now. */
export function tiltOf(ragdoll: Ragdoll, k: number) {
  const axis = new Vector3(0, 1, 0)
    .applyQuaternion(new Quaternion(...ragdoll.asset.parts[k].rotation))
    .applyQuaternion(ragdoll.parts[k].quaternion)
  return Math.asin(Math.min(1, Math.abs(axis.y)))
}

/** The distance between `a` and `b` across up, metres. */
export const flatGap = (a: XYZLike, b: XYZLike) => Math.hypot(a.x - b.x, a.z - b.z)

/** The total of `ragdoll`'s asset masses, kg. */
export const massOf = (ragdoll: Ragdoll) =>
  ragdoll.asset.parts.reduce((sum, part) => sum + part.mass, 0)

/** How far the humanoid's soles' front stands ahead of its place, m: its calves' ends, as round
 *  as they are. */
const SOLE = 0.05

/** What `need` puts in `world` before the body, sized by the humanoid's measures: how high the
 *  body then stands — over a drop, with nothing under it —, and the object it is given. */
function built(world: World, need: RagdollNeed): { stand?: number; object?: Mesh } {
  const { height, leg } = HUMANOID
  if (need.kind === 'ledge') {
    const top = need.height * height,
      edge = -(SOLE + need.ahead * leg)
    block(world, [4, top, 4], [0, top / 2, edge + 2])
    return { stand: top }
  }
  if (need.kind === 'wall') {
    const [top, near] = [need.height * height, -need.ahead * leg]
    block(world, [3, top, 0.2], [0, top / 2, near - 0.1])
  }
  if (need.kind === 'drop') return { stand: need.height * height }
  if (need.kind === 'stairs') {
    const [rise, run] = [need.rise * height, need.run * leg]
    const [top, edge] = [need.steps * rise, -(SOLE + need.ahead * leg)]
    block(world, [4, top, 4], [0, top / 2, edge + 2])
    for (let k = 1; k < need.steps; k++)
      block(world, [4, top - k * rise, run], [0, (top - k * rise) / 2, edge - (k - 0.5) * run])
    return { stand: top }
  }
  if (need.kind === 'object') return { object: block(world, [0.2, 0.2, 0.2], [0.6, 1, 0], 2) }
  if (need.kind === 'weapon')
    return { object: block(world, [0.04, 0.06, 0.3], [0.5, 1.2, -0.3], 1) }
  return {}
}

/** Runs `world` until `done`, `most` seconds at most; whether it came. */
export function until(world: World, done: () => boolean, most: number) {
  for (let f = 0; f < most / STEP && !done(); f++) world.run(1)
  return done()
}

/** The humanoid in `row`'s scene (`needs`), in the state the row starts from (`from`). */
export async function staged(row: RagdollBehaviour) {
  const world = await ragdollWorld()
  const scene = row.needs.map((need) => built(world, need))
  const stand = scene.find((s) => s.stand !== undefined)?.stand ?? 0
  const object = scene.find((s) => s.object)?.object
  const { ragdoll } = made(world, [0, stand, 0], { asset: (a) => withHands(personJoints(a)) })
  ragdoll.mode = 'active'
  // Its bar where the row's point is: from the point under its pelvis a leg down (`pointOf`).
  for (const need of row.needs) {
    if (need.kind !== 'bar') continue
    const [{ height, leg }, hip] = [ragdoll.measures, ragdoll.parts[0].position]
    const at = [hip.x, hip.y - leg + need.up * height, hip.z - need.front * height]
    block(world, [1.2, 0.03, 0.03], at)
  }
  // Let go in the air, it is shown as it starts to fall.
  if (row.from !== 'falling') world.run(30)
  if (row.needs.some((need) => need.kind === 'weapon')) {
    world.wanted.add(joint.fixed(ragdoll.part('hand', 1), object!, { collide: false }))
    world.touch()
    world.run(10)
  }
  if (row.from === 'lying') {
    ragdoll.reflexes = { getUp: 0 }
    ragdoll.fall()
    assert.ok(
      until(world, () => ragdoll.is('settled'), 10),
      `${row.id}: it lay at rest first`,
    )
  }
  if (row.from === 'gripping') {
    ragdoll.show('grab')
    assert.ok(
      until(world, () => ragdoll.is('gripping'), 3),
      `${row.id}: it gripped first`,
    )
  }
  if (row.from === 'aiming') {
    ragdoll.show('aim')
    world.run(Math.ceil(ragdollBehaviour('aim').within / STEP))
  }
  return { world, ragdoll, object }
}

/** A showing as it went: the ragdoll at its end, each part's capsule centre frame by frame, and
 *  the frame it had fallen by (its last, if never). */
export interface Seen {
  readonly ragdoll: Ragdoll
  readonly frames: Vector3[][]
  readonly fell: number
}
/** What is done to a body before it is shown. */
export type Hook = (ragdoll: Ragdoll) => void

/** The row `id` staged and run for its `within`: shown with `params`, or — `null` — left alone
 *  with the reflexes its showing sets; `first` done to the body before either. */
export async function seen(
  id: string,
  params: RagdollPerformParams | null,
  first?: Hook,
): Promise<Seen> {
  const row = ragdollBehaviour(id)
  const { world, ragdoll, object } = await staged(row)
  first?.(ragdoll)
  if (params) ragdoll.show(id as RagdollBehaviourId, object ? { ...params, object } : params)
  else ragdoll.reflexes = row.reflexes
  const frames: Vector3[][] = []
  let fell = -1
  for (let f = 0; f < row.within / STEP; f++) {
    world.run(1)
    frames.push(ragdoll.asset.parts.map((_, k) => centreOf(ragdoll, k)))
    if (fell < 0 && ragdoll.is('fallen')) fell = f
  }
  return { ragdoll, frames, fell: fell < 0 ? frames.length : fell }
}
