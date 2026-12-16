/**
 * An aiming humanoid (`ragdollReflexes.h` law 10, `ragdollAim.cpp`) as the aim tests take it: a
 * person's joints and hands, standing on its balance, its hands aiming at points `FAR` from its
 * eyes — bare, or holding a gun jointed fixed to the hand —, read frame by frame.
 */
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import {
  angleOf,
  block,
  centreOf,
  dot,
  minus,
  personJoints,
  pointOf,
  STEP,
  tipOf,
  turnAbout,
  UP,
  withPerson,
} from './ragdollBehaviour.fixture.ts'
import {
  DEG,
  jointOf,
  placed,
  rankOf,
  tuned,
  turnBetween,
  wrap,
  type BodyPose,
} from './ragdollBehaviourBody.fixture.ts'
import { SETTLE } from './ragdollBehaviourBodies.fixture.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How far the points are from the eyes, m; seconds it aims. */
export const FAR = 5
const AIM = 3
export const SPEED = tuned('aim.speed')
/** Seconds the arm's sweep takes to come up to its speed and to slow from it (`aim.rise`), and
 *  seconds after it the aim is held to be there: a hold's own lag. */
const RISE = tuned('aim.rise', 0.35)
const SETTLED = 0.4

/** A gun in a hand: its size, m — its bore along its own x, through its middle —, its mass, kg,
 *  where its muzzle stands along its bore and the point the other hand holds (null: none), in its
 *  own frame; where its middle stands in the hand's frame — the T pose's, palm down — and its turn
 *  there. */
export interface Gun {
  size: readonly number[]
  mass: number
  muzzle: number
  support: readonly number[] | null
  at: readonly number[]
  turn: Quaternion
}

const about = (x: number, y: number, z: number, angle: number) =>
  new Quaternion().setFromAxisAngle(new Vector3(x, y, z), angle)

/** A pistol in the right hand, its barrel along the hand, the wrist straight behind its grip, its
 *  middle 12 cm out. */
export const PISTOL: Gun = {
  size: [0.2, 0.12, 0.04],
  mass: 1,
  muzzle: 0.1,
  support: null,
  at: [0.12, 0, 0],
  turn: new Quaternion(),
}
/** The pistol in the left hand. */
export const LEFT_PISTOL: Gun = { ...PISTOL, at: [-0.12, 0, 0], turn: about(0, 1, 0, Math.PI) }
/** A rifle shouldered as a person holds one, the forearm coming in from a raised elbow: the right
 *  hand closed on its pistol grip — 10 cm behind its middle and 7 cm under its bore, 8 cm into the
 *  hand —, the hand's axis 60° in from the bore and the bore over the back of the hand, the thumb
 *  over the top; the left hand under its fore-end, 20 cm before its middle. Its butt, 45 cm behind
 *  its middle, comes to the shoulder with the wrist at aim.shouldered. */
export const RIFLE: Gun = {
  size: [0.9, 0.08, 0.06],
  mass: 3.5,
  muzzle: 0.45,
  support: [0.2, -0.04, 0],
  at: [0.13, 0.1, -0.04],
  turn: about(1, 0, 0, 20 * DEG)
    .multiply(about(0, 0, 1, 60 * DEG))
    .multiply(about(1, 0, 0, -90 * DEG)),
}

/** `v` as a point. */
export const xyz = (v: readonly number[]) => ({ x: v[0], y: v[1], z: v[2] })

/** The largest of `key` over `frames`. */
export const most = (frames: readonly Record<string, number>[], key: string) =>
  frames.reduce((m, frame) => Math.max(m, frame[key]), 0)

/** The frame from which an arm swept `sweep` radians has had time to get there and settle. */
export const settledAfter = (sweep: number) => Math.round((sweep / SPEED + RISE + SETTLED) / STEP)

/**
 * Part `k`'s twist on its parent as its joint reads it (`ragdollShared.h` twistOf), rad: its turn
 * on its parent from the middle of its swing cone — the part at rest turned by
 * `R(planeAxis, planeCentre) · R(n, normalCentre)`, `n = twistAxis × planeAxis` (`RagdollJoint`) —
 * split into a swing off that middle and a turn about its twist axis: that turn, within a half
 * turn either way. The T-posed humanoid's bones stand unturned at rest.
 */
export function twistOf(ragdoll: Ragdoll, k: number) {
  const { joint, parent } = ragdoll.asset.parts[k]
  const axis = new Vector3().fromArray(joint.twistAxis),
    plane = new Vector3().fromArray(joint.planeAxis)
  const normal = axis.clone().cross(plane)
  const middle = new Quaternion()
    .setFromAxisAngle(plane, joint.planeCentre ?? 0)
    .multiply(new Quaternion().setFromAxisAngle(normal, joint.normalCentre ?? 0))
  const turn = middle
    .invert()
    .multiply(ragdoll.parts[parent].quaternion.clone().invert())
    .multiply(ragdoll.parts[k].quaternion)
  return wrap(2 * Math.atan2(dot(turn, axis), turn.w))
}

/** The humanoid with a person's joints and hands standing on its balance `SETTLE` frames: its
 *  world, ragdoll and reader, and the meshes the reader follows. */
export async function aimBody() {
  const meshes: Mesh[] = []
  const { world, ragdoll, run } = await standingBody({ asset: withPerson, meshes, settle: SETTLE })
  return { world, ragdoll, run, meshes }
}
export type AimBody = Awaited<ReturnType<typeof aimBody>>

/** Puts `gun` in the hand on `side` of `body` — on its forearm, `holder`, for an arm with no hand,
 *  placed in the forearm's frame as in a hand's — as that hand's weapon, jointed fixed to it, their
 *  contacts off, and steps a frame; its rank among the reader's poses. */
export function armed(body: AimBody, side: -1 | 1, gun: Gun, holder: 'hand' | 'lowerArm' = 'hand') {
  const { world, ragdoll, meshes } = body
  const hand = rankOf(ragdoll, holder, side)
  const mesh = block(world, gun.size, pointOf(ragdoll, hand, gun.at).toArray(), gun.mass)
  mesh.quaternion.copy(ragdoll.parts[hand].quaternion).multiply(gun.turn)
  world.wanted.add(joint.fixed(ragdoll.part(hand), mesh, { collide: false }))
  world.touch()
  ragdoll.weapon(side, {
    object: mesh,
    muzzle: { x: gun.muzzle, y: 0, z: 0 },
    direction: { x: 1, y: 0, z: 0 },
    support: gun.support ? xyz(gun.support) : undefined,
  })
  const at = meshes.push(mesh) - 1
  body.run.run(1)
  return at
}

/** How far a gun at `pose` is rolled about its bore from upright, radians: its top's turn from up,
 *  both across the bore. */
function cantOf(pose: BodyPose) {
  const bore = new Vector3(1, 0, 0).applyQuaternion(pose.quaternion)
  return Math.abs(turnAbout(new Vector3(0, 1, 0).applyQuaternion(pose.quaternion), UP, bore))
}

/** The angle between the line of fire of `gun`, its body at `pose`, and the way from its muzzle to
 *  `point`. */
export function muzzleOff(pose: BodyPose, gun: Gun, point: Vector3) {
  const muzzle = placed(pose, { x: gun.muzzle, y: 0, z: 0 })
  return angleOf(new Vector3(1, 0, 0).applyQuaternion(pose.quaternion), minus(point, muzzle))
}

/**
 * `aimBody`'s right arm — both arms for `side` 0 — aiming `AIM` s at the point `FAR` along `way`
 * from its eyes, the right hand holding `gun` when given, the point moving `drift` m/s to its
 * right: frame by frame the angle between the eye line to the point and the one through the right
 * hand's tip, that hand's axis's angle to the point, its bend off the forearm, the muzzle line's,
 * the arm's sweep speed, the wrist's distance from the shoulder, the left hand's tip's from the
 * support, the hand's spin, and how far the centre of mass of the body and what it holds moved
 * across the ground; its status rises; the sweep's angle.
 */
export async function aiming(way: Vector3, gun: Gun | null = null, drift = 0, side: 0 | 1 = 1) {
  const body = await aimBody()
  const { ragdoll, run } = body
  const [head, hand, left] = [
    rankOf(ragdoll, 'head'),
    rankOf(ragdoll, 'hand', 1),
    rankOf(ragdoll, 'hand', -1),
  ]
  const [shoulder, forearm] = [rankOf(ragdoll, 'upperArm', 1), rankOf(ragdoll, 'lowerArm', 1)]
  const held = gun && armed(body, 1, gun)
  const mass = massOf(ragdoll)
  const centre = () => {
    const pose = held === null ? undefined : run.poses[held]
    const sum = massCentre(ragdoll).multiplyScalar(mass)
    if (!gun || !pose) return sum.multiplyScalar(1 / mass)
    return sum.addScaledVector(pose.position, gun.mass).multiplyScalar(1 / (mass + gun.mass))
  }
  const arm = () => minus(tipOf(ragdoll, hand), jointOf(ragdoll, shoulder))
  const point = centreOf(ragdoll, head).add(way.clone().multiplyScalar(FAR))
  const sweep = angleOf(arm(), minus(point, jointOf(ragdoll, shoulder)))
  const stood = centre()
  let [before, turn] = [arm(), new Quaternion().copy(ragdoll.parts[hand].quaternion)]
  const frames: Record<string, number>[] = []
  ragdoll.aim(point, side)
  run.run(Math.round(AIM / STEP), () => {
    if (drift) {
      point.x += drift * STEP
      ragdoll.aim(point, side)
    }
    const [eye, tip, wrist, now] = [
      centreOf(ragdoll, head),
      tipOf(ragdoll, hand),
      jointOf(ragdoll, hand),
      arm(),
    ]
    const moved = minus(centre(), stood)
    const frame: Record<string, number> = {
      eyeLine: angleOf(minus(tip, eye), minus(point, eye)),
      axis: angleOf(minus(tip, wrist), minus(point, wrist)),
      bend: angleOf(minus(wrist, jointOf(ragdoll, forearm)), minus(tip, wrist)),
      sweep: angleOf(now, before) / STEP,
      out: wrist.distanceTo(jointOf(ragdoll, shoulder)),
      spin: turnBetween(turn.elements, ragdoll.parts[hand].quaternion.elements) / STEP,
      drift: Math.hypot(moved.x, moved.z),
    }
    const pose = held === null ? undefined : run.poses[held]
    if (gun && pose) {
      frame.muzzle = muzzleOff(pose, gun, point)
      if (gun.support) {
        frame.support = tipOf(ragdoll, left).distanceTo(placed(pose, xyz(gun.support)))
        frame.cant = cantOf(pose)
      }
    }
    before = now
    turn = new Quaternion().copy(ragdoll.parts[hand].quaternion)
    frames.push(frame)
  })
  return { frames, run, sweep }
}

/** The longest a body takes to fall asleep, s; frames it is watched asleep. */
export const REST_WITHIN = 8
const WATCHED = 60

/** Runs `body` a frame — what the page just asked written and stepped: a body that slept holding
 *  its aim or its reach is woken by its release, the sleep read before it stale —, then until it
 *  sleeps, `REST_WITHIN` s at most: whether it slept, and the steps its reflexes ran and its drive
 *  was applied over the `WATCHED` frames after. Asleep once settled as
 *  the page tells it (`is('settled')`): what it was asked last — a release, a grab — written and
 *  answered, never a sleep the simulation told before it heard that. */
export function restCost({ world, ragdoll, run }: Pick<AimBody, 'world' | 'ragdoll' | 'run'>) {
  const reflexes = world.jolt.raw.exports.jolt_reflex_visits as () => number,
    drives = world.jolt.raw.exports.jolt_drive_visits as () => number
  run.run(1)
  const slept = run.until(() => run.has(S.asleep) && ragdoll.is('settled'), REST_WITHIN)
  const [r, d] = [reflexes(), drives()]
  run.run(WATCHED)
  return { slept, reflexes: reflexes() - r, drives: drives() - d, watched: WATCHED }
}

/** `asset` with a person's joints, its right shoulder's twist range the one `twist` makes of a
 *  person's ends. */
export const withRightShoulder =
  (twist: (min: number, max: number) => readonly [number, number]) =>
  (asset: RagdollAsset): RagdollAsset => ({
    parts: personJoints(asset).parts.map((part) => {
      if (part.role !== 'upperArm' || part.side < 0) return part
      const [twistMin, twistMax] = twist(part.joint.twistMin, part.joint.twistMax)
      return { ...part, joint: { ...part.joint, twistMin, twistMax } }
    }),
  })

/** `ragdoll`'s trunk turned about up by `turnAt(frame)`, rad, at the reader's `frame`, its spine
 *  and its chest each half of it, written on `model`'s bones as a clip writes them
 *  (`armsForward`). */
export function trunkTurning(
  model: LoadedModel,
  ragdoll: Ragdoll,
  turnAt: (frame: number) => number,
) {
  const bones = (['spine', 'chest'] as const).map((role) =>
    model.bone(ragdoll.asset.parts[rankOf(ragdoll, role)].bone)!,
  )
  return (frame: number) => {
    const turn = turnAt(frame)
    for (const bone of bones) bone.quaternion.setFromAxisAngle(UP, turn / bones.length)
  }
}
