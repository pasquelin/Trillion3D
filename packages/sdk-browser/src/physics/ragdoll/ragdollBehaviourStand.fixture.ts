/**
 * The standing body as its module reads it (`ragdollReflexes.h` law 1): its centre of mass from
 * its parts' masses as Jolt runs them (`partMasses`), its velocity and its capture point from
 * it, and its soles' steps: when one leaves the ground and when it comes back down; and the
 * humanoid staged in the scene a row of the catalogue is shown in by the engine's own staging
 * (`staged`, `stageBehaviour`), and that showing frame by frame (`seen`).
 * Lengths in metres, a frame one fixed step.
 */
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  ragdollBehaviour,
  type RagdollBehaviourId,
  type RagdollNeed,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STAGING } from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { humanoid } from './ragdollHumanoid.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import {
  angleOf,
  block,
  centreOf,
  G,
  lineOf,
  lowestOf,
  made,
  STEP,
  UP,
  withPerson,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { frames, rankOf, trunkOf } from './ragdollBehaviourBody.fixture.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'
import { centresOf, linesOf, noteOthers } from './ragdollBehaviourBodies.fixture.ts'
import { contactsOf, tellContacts } from './ragdollContacts.fixture.ts'
import { quadruped } from './ragdollCreature.fixture.ts'
import { partMasses } from './ragdollMeasures.ts'
import { heard, massCentre } from './ragdollReflexes.fixture.ts'
import { stageBehaviour } from './ragdollStage.ts'
import { stageWorld } from './ragdollStageWorld.fixture.ts'
import type { Ragdoll, RagdollPerformParams } from './ragdollTypes.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'

/** The least height over the ground a capture point's pendulum is read at, metres. */
const LEAST_HEIGHT = 0.05

/**
 * Follows `ragdoll`'s centre of mass as its module weighs it (`partMasses`): `read()` after each
 * frame takes the centre and its velocity over that frame; `capture(ground)` is the capture point
 * across up, ξ = c + v / ω with ω = √(G / h), h the centre's height over `ground`.
 */
export function motionOf(ragdoll: Ragdoll) {
  const masses = partMasses(ragdoll.asset)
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
const TOUCH = 0.01

/** A sole's step: its part's rank, the frames it went up and came back down (none: still up),
 *  and its capsule's centre then. */
interface SoleStep {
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
export const tiltOf = (ragdoll: Ragdoll, k: number) =>
  Math.asin(Math.min(1, Math.abs(lineOf(ragdoll, k).y)))

/** The distance between `a` and `b` across up, metres. */
export const flatGap = (a: XYZLike, b: XYZLike) => Math.hypot(a.x - b.x, a.z - b.z)

export { massOf }

/** Each test world's staging, the last (`staged`). */
const stagings = new WeakMap<World, ReturnType<typeof stageBehaviour>>()
/** What `world`'s row was staged with: its scene's nodes by need, its other bodies. */
export const stagingOf = (world: World) => stagings.get(world)

/** The wall `world`'s row was staged with (`ragdollScenery.ts` thingOf), along z — the humanoid's
 *  front -z —: its near face's z and its side, -1 behind the body's place and 1 ahead of it; a
 *  part's centre at z stands (z - face) * side off it, less the part's reach that way. */
export function wallFace(world: World) {
  const s = stagingOf(world)!.scenery
  const [wall] = s.nodes.get('wall')!
  const side = Math.sign(s.at.z - wall.position.z)
  return { face: wall.position.z + (side * s.values.ground.wallThick * s.body.leg) / 2, side }
}

/** A reader of how far part `k`'s surface stands off the wall staged in `world` (`wallFace`) now,
 *  m: below 0 into it. */
export function offWall(world: World, ragdoll: Ragdoll) {
  const { face, side } = wallFace(world)
  return (k: number) => (centreOf(ragdoll, k).z - face) * side - ragdoll.asset.parts[k].radius
}

/** How upright its trunk stands now (`trunkOf`): the cosine of its tilt from up, which the
 *  engine's `uprightOf` reads and `tuning.balance.upright` bounds. */
export function uprightOf(ragdoll: Ragdoll) {
  const trunk = trunkOf(ragdoll)
  return trunk.dot(UP) / trunk.length()
}

/** Its hips' and knees' folds now, rad, left then right, 0 straight: each thigh's line off
 *  straight down its pelvis's — its pelvis's line up, a thigh's down —, each calf's off its
 *  thigh's (`lineOf`). */
export function legBends(ragdoll: Ragdoll) {
  const line = (role: 'pelvis' | 'thigh' | 'calf', side?: -1 | 1) =>
    lineOf(ragdoll, rankOf(ragdoll, role, side))
  return ([-1, 1] as const).flatMap((s) => [
    Math.PI - angleOf(line('pelvis'), line('thigh', s)),
    angleOf(line('thigh', s), line('calf', s)),
  ])
}

/**
 * The humanoid — of `asset` (`made`'s), a quadruped in its place for a row of a creature — made at
 * the origin of a test world, its front -z — turned `turn` rad about up, when asked, on its
 * animation, the staging's place wait run after the turn, then staged by the engine
 * (`stageBehaviour`): its row's scene built about it (`needs`), it in the state the row starts from
 * (`from`), the other bodies made on new humanoids; its engine id, to read its status and its
 * scene's bodies by (`reader`). A staging refused throws its `RangeError`.
 */
export async function staged(
  row: Parameters<typeof stageBehaviour>[1],
  asset = withPerson,
  turn = 0,
) {
  const world = await ragdollWorld()
  const creature = row.needs.some((need) => need.kind === 'creature')
  const { ragdoll, model, id } = made(world, [0, 0, 0], creature ? { of: quadruped() } : { asset })
  if (turn) {
    model.quaternion.setFromAxisAngle(UP, turn)
    world.run(frames(RAGDOLL_STAGING.wait.place.default))
  }
  const another = () => humanoid().model
  const done = stageBehaviour(ragdoll as RagdollHandle, row, stageWorld(world), { another })
  while (!done.over) world.run(1)
  if (done.error) throw done.error
  stagings.set(world, done)
  noteOthers(ragdoll, done)
  return { world, ragdoll, object: done.object, id, about: done.about }
}

/** `row`'s first need of `kind`; a row with none throws. */
export function needOf<K extends RagdollNeed['kind']>(
  row: { readonly needs: readonly RagdollNeed[] },
  kind: K,
) {
  const need = row.needs.find((each) => each.kind === kind)
  if (!need) throw new Error(`the row needs no ${kind}`)
  return need as Extract<RagdollNeed, { kind: K }>
}

/** A platform 4 m square and `top` high in `world`, its edge `off` from the origin along `way` (a
 *  unit way across up): a body on it at the origin drops off it along `way`. Lengths in metres. */
export const ledge = (world: World, top: number, way: readonly number[], off: number) =>
  block(world, [4, top, 4], [way[0] * (off - 2), top / 2, way[2] * (off - 2)])

/** A showing as it went: the ragdoll at its end, every event it told from its staging on, each
 *  part's capsule centre frame by frame — and its capsule line (`lineOf`), when asked
 *  (`Showing.lines`; none else) —, and the frame it had fallen by (its last, if never). */
export interface Seen {
  readonly ragdoll: Ragdoll
  readonly told: readonly string[]
  readonly frames: Vector3[][]
  readonly lines: Vector3[][]
  readonly fell: number
}
/** What is done to a body before it is shown. */
export type Hook = (ragdoll: Ragdoll) => void
/** How a showing is staged and what it records beyond its parts' centres: the body's `asset`
 *  (`staged`'s, a person's with hands, by default), the `needs` of its scene in place of its row's,
 *  and each part's capsule line frame by frame (`lines`). */
export interface Showing {
  readonly asset?: (a: RagdollAsset) => RagdollAsset
  readonly needs?: readonly RagdollNeed[]
  readonly lines?: boolean
}

/** The showings this process ran with nothing done first, no object given and on the row's own
 *  body and scene, by row, params and what they recorded: each the same run, read only once it is
 *  over. */
const runs = new Map<string, Promise<Seen>>()

/** The row `id` staged — `on` its body and scene — and run for its `within`, each step's contacts
 *  told as a session tells them (`tellContacts`): shown with `params`, or — `null` — left alone
 *  with the reflexes its showing sets; `first` done to the body before either. One with no `first`,
 *  no `object` and the row's own body and scene is run once a process and shared. */
export function seen(
  id: string,
  params: RagdollPerformParams | null,
  first?: Hook,
  on: Showing = {},
) {
  if (first || params?.object || on.asset || on.needs) return showing(id, params, first, on)
  const key = `${id}|${JSON.stringify(params)}|${on.lines === true}`
  let run = runs.get(key)
  if (!run) runs.set(key, (run = showing(id, params, undefined, on)))
  return run
}

/** `seen`'s run. */
async function showing(
  id: string,
  params: RagdollPerformParams | null,
  first: Hook | undefined,
  on: Showing,
): Promise<Seen> {
  const row = ragdollBehaviour(id)
  const stage = on.needs ? { ...row, needs: on.needs } : row
  const { world, ragdoll, object, about } = await staged(stage, on.asset)
  const thing = object ?? about
  const told = heard(ragdoll)
  first?.(ragdoll)
  if (params) ragdoll.show(id as RagdollBehaviourId, thing ? { ...params, object: thing } : params)
  else ragdoll.reflexes = row.reflexes
  const frames: Vector3[][] = [],
    lines: Vector3[][] = [],
    contacts = contactsOf(world)
  let fell = -1
  for (let f = 0; f < row.within / STEP; f++) {
    world.run(1)
    tellContacts(world, contacts)
    frames.push(centresOf(ragdoll))
    if (on.lines) lines.push(linesOf(ragdoll))
    if (fell < 0 && ragdoll.is('fallen')) fell = f
  }
  return { ragdoll, told, frames, lines, fell: fell < 0 ? frames.length : fell }
}
