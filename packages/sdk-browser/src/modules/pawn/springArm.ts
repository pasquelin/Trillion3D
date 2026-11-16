import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import { isZeroVector3 } from '../../../../math/src/vector/vector.ts'
import type { ArmProbe } from '../../../../sdk-core/src/collision/characterSettings.ts'
import type { SpringArmSettings } from '../../../../sdk-core/src/collision/springArmSettings.ts'
import type { Guides } from '../../modules/guides/engine.ts'
import { lagRotation, quaternionRotator, rotatorQuaternion } from './armRotation.ts'
import { lagLocation } from './armLag.ts'
import { createLagMarkers } from './armMarkers.ts'

/** Unreal's floor on `CameraLagMaxTimeStep` (`USpringArmComponent::OnRegister`): no sub-step shorter. */
const LEAST_STEP = 1 / 200

/** A turn the arm reads, as a rotator (`[pitch, yaw, roll]`, `armRotation.ts`) and as the
 *  quaternion of the same turn. */
interface Turn {
  rotator: Float64Array
  quaternion: Float64Array
}

/** Where the arm hangs this frame, and the two turns it may follow. */
export interface ArmMount {
  /** Its pivot in the world: the eye, the body's origin, a node, each moved by `armPivot`. */
  pivot: Float64Array
  /** The player's look (Unreal's control rotation). */
  look: Turn
  /** Its parent's turn: the body's, or `armParent`'s. */
  parent: Turn
}

/** What a frame of the arm writes: the camera's place and turn, and the origin it frames. */
export interface ArmPose {
  position: Float64Array
  orientation: Float64Array
  origin: Float64Array
}

/**
 * What the arm works out of its settings when one is written (`SpringArm.heard`), never in a frame
 * — Unreal's `OnRegister` floors the sub-step so —: the flags a frame branches on.
 */
export interface ArmPlan {
  /** It reads the rotators of its turns — an axis held, or its rotation lagging —; else it takes
   *  the quaternion it follows as is. */
  reads: boolean
  /** It reads the look's rotator (`reads` with `armFollowsLook`): its controller writes it. */
  readsLook: boolean
  /** It reads its parent's rotator (`reads` without `armFollowsLook`): its controller writes it. */
  readsParent: boolean
  /** Its location lags (`armLag`). */
  lags: boolean
  /** The camera is the origin's own point and turn: no length, no offset, no lag, no axis held. */
  still: boolean
  /** Its markers show: `armDrawLagMarkers` on a lagging arm. */
  marks: boolean
  /** The longest sub-step of a lag: `armLagMaxTimeStep`, never under Unreal's 1/200 s. */
  step: number
}

/** Whether the arm holds an axis of what it follows. */
const holds = (s: SpringArmSettings) =>
  s.armPitch !== null || !s.armInheritPitch || !s.armInheritYaw || !s.armInheritRoll

/** Works `plan` out of the settings `s`. */
function planArm(plan: ArmPlan, s: SpringArmSettings) {
  plan.reads = s.armRotationLag || holds(s)
  plan.readsLook = plan.reads && s.armFollowsLook
  plan.readsParent = plan.reads && !s.armFollowsLook
  plan.lags = s.armLag
  plan.still =
    !plan.reads &&
    !s.armLag &&
    s.armLength === 0 &&
    isZeroVector3(s.armTargetOffset) &&
    isZeroVector3(s.armOffset)
  plan.marks = s.armDrawLagMarkers && s.armLag
  plan.step = Math.max(s.armLagMaxTimeStep, LEAST_STEP)
}

/** `out` = the rotator the arm aims at (`GetTargetRotation`): the look's or the parent's, each axis
 *  it does not inherit held — the pitch at `armPitch`, else level. */
function targetRotation(out: Float64Array, mount: ArmMount, s: SpringArmSettings) {
  const from = (s.armFollowsLook ? mount.look : mount.parent).rotator
  out[0] = s.armPitch !== null || !s.armInheritPitch ? (s.armPitch ?? 0) : from[0]
  out[1] = s.armInheritYaw ? from[1] : 0
  out[2] = s.armInheritRoll ? from[2] : 0
}

/** What the arm keeps from one frame to the next, Unreal's `PreviousDesiredLoc` and
 *  `PreviousDesiredRot`: where its lag held the origin, the rotator it turned to, and whether the
 *  lags start again at the next frame's (`snap`); and what a frame writes on the way. */
interface ArmState {
  plan: ArmPlan
  lagged: Float64Array
  turned: Float64Array
  desired: Float64Array
  fresh: boolean
  end: Float64Array
  reach: Float64Array
  markers: ReturnType<typeof createLagMarkers>
  sweep: ReturnType<typeof createArmSweep>
}

/** What the arm hangs from and writes (`createArmBuffers`, `armMount.ts`). */
type ArmBuffers = { mount: ArmMount; armPose: ArmPose }

/** The turn of the arm this frame into `out`, its rotation lagged where it lags; the rotator it
 *  turned to kept while it reads them (`turned`). */
function turnArm(
  state: ArmState,
  s: SpringArmSettings,
  mount: ArmMount,
  delta: number,
  out: Float64Array,
) {
  const { desired, turned, plan } = state
  if (!plan.reads) {
    // Copied number by number: a typed array's `set` costs a call each frame.
    const source = (s.armFollowsLook ? mount.look : mount.parent).quaternion
    for (let k = 0; k < 4; k++) out[k] = source[k]
    return
  }
  targetRotation(desired, mount, s)
  if (!s.armRotationLag || state.fresh) for (let k = 0; k < 3; k++) turned[k] = desired[k]
  if (!s.armRotationLag) return rotatorQuaternion(out, desired)
  lagRotation(turned, desired, delta, s.armRotationLagSpeed, s.armLagSubstepping, plan.step)
  rotatorQuaternion(out, turned)
}

/** The origin lagged (`state.lagged`, Unreal's `PreviousDesiredLoc`) toward `origin`, its markers
 *  shown where they show; returns it. */
function followArm(state: ArmState, s: SpringArmSettings, origin: Float64Array, delta: number) {
  const { lagged, plan } = state
  if (state.fresh) for (let k = 0; k < 3; k++) lagged[k] = origin[k]
  const held = lagLocation(
    lagged,
    origin,
    delta,
    s.armLagSpeed,
    s.armLagSubstepping,
    plan.step,
    s.armLagMaxDistance,
  )
  if (plan.marks) state.markers.show(true, origin, lagged, held)
  return lagged
}

/** The arm's sweep against the world: one asked of the probe at a time, the clear share its last
 *  answer gave kept; `changed` is told when an answer moves the camera. */
function createArmSweep(changed: () => void) {
  let clear = 1,
    /** The probe a sweep was asked of and not answered yet: asked again of another. */
    asked: ArmProbe | null = null
  const heard = (share: number) => {
    // An answer to a sweep no longer asked (the collision turned off since) moves nothing.
    if (!asked) return
    asked = null
    if (share === clear) return
    clear = share
    changed()
  }
  return {
    /** The share of the way from `origin` to `end` the camera may go: all of it with no collision,
     *  no probe or no length (Unreal sweeps no arm of none, `TargetArmLength != 0`), else what the
     *  last answer gave, a sweep asked again once answered. The collision off forgets the sweep asked: turned on again, the arm
     *  asks one at once. */
    share(
      s: SpringArmSettings,
      probe: ArmProbe | undefined,
      origin: Float64Array,
      end: Float64Array,
    ) {
      if (!s.armCollision || s.armLength === 0 || !probe) {
        asked = null
        return (clear = 1)
      }
      if (asked !== probe) {
        asked = probe
        probe(origin, end, s.armProbeRadius, s.armProbeChannel, heard)
      }
      return clear
    },
  }
}

/** The arm's plan worked out again after a write; a lag turned on starts from where the arm stood
 *  the frame before, as Unreal's keeps `PreviousDesiredLoc` and `PreviousDesiredRot` whether it
 *  lags or not. */
function hearArm(state: ArmState, s: SpringArmSettings, { mount, armPose }: ArmBuffers) {
  const { plan } = state,
    { reads, lags } = plan
  planArm(plan, s)
  if (!plan.marks) state.markers.hide()
  if (state.fresh) return
  if (plan.reads && !reads)
    quaternionRotator(state.turned, (s.armFollowsLook ? mount.look : mount.parent).quaternion)
  if (plan.lags && !lags) state.lagged.set(armPose.origin)
}

/** Writes the camera on the arm into `armPose`, `delta` seconds after the last; asks `probe`, where
 *  given, to sweep it where it collides. */
function placeArm(
  state: ArmState,
  s: SpringArmSettings,
  { mount, armPose }: ArmBuffers,
  delta: number,
  probe: ArmProbe | undefined,
) {
  const { origin, orientation, position } = armPose,
    { pivot } = mount,
    { end, reach } = state,
    aim = s.armTargetOffset,
    socket = s.armOffset
  origin[0] = pivot[0] + aim[0]
  origin[1] = pivot[1] + aim[1]
  origin[2] = pivot[2] + aim[2]
  turnArm(state, s, mount, delta, orientation)
  if (state.plan.still) {
    // The camera is the origin, the numbers the whole way gives.
    for (let k = 0; k < 3; k++) position[k] = origin[k]
    state.fresh = false
    return
  }
  const base = state.plan.lags ? followArm(state, s, origin, delta) : origin
  state.fresh = false
  rotateByQuaternion(reach, orientation, socket[0], socket[1], socket[2] + s.armLength)
  for (let k = 0; k < 3; k++) end[k] = base[k] + reach[k]
  const clear = state.sweep.share(s, probe, origin, end)
  for (let k = 0; k < 3; k++) position[k] = origin[k] + (end[k] - origin[k]) * clear
}

/**
 * ONE SPRING ARM, Unreal's `UpdateDesiredArmLocation` for any body (`SpringArmSettings`): hung
 * where `buffers.mount` says, it writes the camera into `buffers.armPose`. It reads `settings` live,
 * and works out what a frame branches on when one is written (`heard`); `changed` is told when an
 * answer of the probe moves the camera, `guides` is where its lag markers are drawn.
 */
export function createSpringArm(
  settings: SpringArmSettings,
  buffers: ArmBuffers,
  changed: () => void,
  guides: () => Guides | null | undefined,
) {
  const plan: ArmPlan = {
    ...{ reads: false, readsLook: false, readsParent: false, lags: false },
    ...{ still: false, marks: false, step: LEAST_STEP },
  }
  planArm(plan, settings)
  const markers = createLagMarkers(guides)
  const state: ArmState = {
    ...{ plan, fresh: true, markers, sweep: createArmSweep(changed) },
    ...{ lagged: new Float64Array(3), turned: new Float64Array(3), desired: new Float64Array(3) },
    ...{ end: new Float64Array(3), reach: new Float64Array(3) },
  }
  return {
    /** What a frame branches on, worked out at each write (`heard`); read, never written. */
    plan: plan as Readonly<ArmPlan>,
    /** A setting of the arm was written: the plan is worked out again (`hearArm`). */
    heard: () => hearArm(state, settings, buffers),
    /** The pivot jumped — a teleport, a pawn taken —: the lags start again there. */
    snap() {
      state.fresh = true
    },
    /** The controller stood the camera at the origin itself (`plan.still`), written in
     *  `armPose.origin`: a lag turned on starts from there. */
    rest() {
      state.fresh = false
    },
    /** Writes the camera on the arm, `delta` seconds after the last (`placeArm`). */
    place: (delta: number, probe: ArmProbe | undefined) =>
      placeArm(state, settings, buffers, delta, probe),
    /** Takes its markers out of the guides. */
    dispose: markers.hide,
  }
}

/** A spring arm (`createSpringArm`). */
export type SpringArm = ReturnType<typeof createSpringArm>
