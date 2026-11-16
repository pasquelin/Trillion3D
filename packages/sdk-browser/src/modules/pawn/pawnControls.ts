import { createChangeGate, createControlBase } from '../../camera/controls/base.ts'
import { controlPose, type ControlPose } from '../../camera/controls/pose.ts'
import { createHead, HEAD_DEFAULTS, headLock, type PersonHead } from '../../camera/controls/look.ts'
import type { CameraControlBase, ControlCamera } from '../../camera/controls/types.ts'
import type { CharacterControlInput } from '../../camera/controls/characterGiven.ts'
import type { SpringArmSettings } from '../../../../sdk-core/src/collision/springArmSettings.ts'
import type { ArmProbe } from '../../../../sdk-core/src/collision/characterSettings.ts'
import { yawPitchQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import { createSpringArm, type SpringArm } from './springArm.ts'
import { quaternionRotator } from './armRotation.ts'
import { createArmBuffers, hangingFrom, nodeMount } from './armMount.ts'
import type { ArmControls } from './armControls.ts'
import type { Guides } from '../../modules/guides/engine.ts'
import { pawnRoute, trackPawnKeys, type PawnRoute } from './pawnInput.ts'
import { followPose } from './followPose.ts'
import { rethrow, type Report } from './pageCalls.ts'
import type { Pawn } from './pawn.ts'

/**
 * A PAWN IN THE PLAYER'S HAND (`world.controls.possess`), Unreal's `APlayerController` over an
 * `APawn`: the pointer turns the look (its control rotation, set to the pawn's turn when taken), the
 * keys or the game's `input` reach the pawn's vehicle or driver (`pawnInput.ts`), and the camera
 * stands on the pawn's spring arm (`springArm.ts`), hung from its body where the frame draws it.
 */
export interface PawnCameraControls extends CameraControlBase, PersonHead, ArmControls {
  /** The pawn in hand; the world's controls set it once, before the first step. */
  pawn: Pawn | null
  /** Its spring arm's settings, read live; the world's controls set them with the pawn. */
  arm: SpringArmSettings | null
  /** What the game hands the pawn in place of the keys; `null` reads the keys. */
  input: CharacterControlInput | null
  /** Lives `delta` seconds and places the camera; returns whether it moved. */
  update(delta?: number): boolean
  /** Lets go of what the pawn holds of the player's input: a vehicle's pedals released. */
  release(): void
}

/** The controls and what the world's controls set on them (`PawnHands.bind`), kept off the public
 *  type: the world's guides, the probe its physics answers through the pawn's body, where what the
 *  pawn's `drive` throws is told. */
type PawnApi = PawnCameraControls & {
  guides: Guides | null
  probe: ArmProbe | null
  report: Report
}

/** What a pawn's camera is placed with each frame. */
type PawnRig = ReturnType<typeof createArmBuffers> & {
  pose: ControlPose
  gate: ReturnType<typeof createChangeGate>
  /** The look the head turned to, and the camera's numbers the gate compares — none until the
   *  first placing (`NaN`). */
  orientation: Float64Array
  moved: Float64Array
  /** The seconds lived since the camera was last placed. */
  owed: number
  /** Whether the arm's mount walked the body's world matrix the last time it hung from it — at the
   *  first advance, at the last placing —, which the eyes read (`pawnEyes`). */
  mounted: boolean
}

/** The look starts as the pawn is turned (Unreal's `SetControlRotation(GetActorRotation())`):
 *  written to the camera, which the head reads back as a host's turn. */
function takeTurn(rig: PawnRig, pawn: Pawn) {
  const { mount, armPose, pose, orientation } = rig
  nodeMount(rig, pawn.body, null, true)
  rig.mounted = true
  const [pitch, yaw] = mount.parent.rotator
  pose.readPosition(armPose.position)
  pose.write(armPose.position, yawPitchQuaternion(orientation, yaw, pitch))
}

/** Places the camera on `spring` hung from the pawn's body or `armParent`, over the seconds owed;
 *  returns whether it moved. */
function placePawn(
  rig: PawnRig,
  pawn: Pawn,
  arm: SpringArmSettings,
  spring: SpringArm,
  probe?: ArmProbe,
) {
  const { mount, armPose, pose, orientation, moved } = rig,
    { plan } = spring,
    parent = hangingFrom(rig, arm.armParent)
  rig.mounted = !parent
  nodeMount(rig, parent ?? pawn.body, arm.armPivot, plan.readsParent)
  if (plan.readsLook) quaternionRotator(mount.look.rotator, orientation)
  spring.place(rig.owed, probe)
  rig.owed = 0
  const { position, orientation: turned } = armPose
  pose.write(position, turned, arm.armLength > 0 ? armPose.origin : undefined)
  // Copied number by number: a typed array's `set` costs a call each frame.
  for (let k = 0; k < 3; k++) moved[k] = position[k]
  for (let k = 0; k < 4; k++) moved[3 + k] = turned[k]
  return rig.gate(moved)
}

/** The pawn's eyes (Unreal's `GetActorEyesViewPoint`): its body's origin where the last frame placed
 *  it, its world matrix as the arm's mount walked it (`PawnRig.mounted`) — the chain walked once a
 *  frame —, else walked here, the arm hung elsewhere; `false` with no pawn. */
function pawnEyes(rig: PawnRig, pawn: Pawn | null, out: Float64Array) {
  const body = pawn?.body
  if (!body) return false
  if (!rig.mounted) body.updateWorldMatrix(true, false)
  const m = body.matrixWorld.elements
  for (let k = 0; k < 3; k++) out[k] = m[12 + k]
  return true
}

/** The world's camera changed to `camera`: the pawn's pose reads and writes it, its `object` with it;
 *  in hand (`placed`), it is written where the pawn placed the last — once it has placed one —, so the
 *  head never takes it for a host's turn. */
function followPawn(
  rig: PawnRig,
  api: { object: ControlPose['object'] },
  camera: ControlCamera,
  placed: boolean,
) {
  const { pose, moved } = rig
  followPose(pose, camera)
  api.object = pose.object
  if (placed && !Number.isNaN(moved[0])) pose.write(moved.subarray(0, 3), moved.subarray(3))
}

/** A pawn's rig over `camera`: the head's turn is the arm's look itself. */
function createPawnRig(camera: ControlCamera, base: ReturnType<typeof createControlBase>): PawnRig {
  const buffers = createArmBuffers()
  return {
    ...buffers,
    ...{ pose: controlPose(camera), gate: createChangeGate(base, 7), owed: 0, mounted: false },
    ...{ orientation: buffers.mount.look.quaternion, moved: new Float64Array(7).fill(NaN) },
  }
}

export function createPawnCameraControls(
  camera: ControlCamera,
  surface: HTMLElement,
): PawnCameraControls {
  const base = createControlBase(),
    rig = createPawnRig(camera, base)
  let route: PawnRoute | null = null,
    spring: SpringArm | null = null
  const api: PawnApi = {
    ...base.api,
    object: rig.pose.object,
    ...HEAD_DEFAULTS,
    ...headLock(() => head),
    ...{ pawn: null, arm: null, input: null, guides: null, probe: null, report: rethrow },
    /** A setting of its arm was written: the arm works its plan out again. */
    armChanged: () => spring?.heard(),
    eyes: (out) => pawnEyes(rig, api.pawn, out),
    /** Lets go of what the pawn held — a vehicle's pedals released —, as Unreal's
     *  `APawn::UnPossessed` drops its input before telling the pawn. */
    release: () => route?.release(),
    follow: (next, placed) => followPawn(rig, api, next, placed),
    advance(delta: number) {
      const { pawn } = api
      if (!pawn) return
      if (!route) {
        takeTurn(rig, pawn)
        route = pawnRoute(pawn, api.report)
      }
      head.turn(rig.orientation)
      route.step(api.input, keys, delta)
      rig.owed += delta
    },
    place() {
      const { pawn, arm } = api
      if (!pawn || !arm) return false
      spring ??= createSpringArm(arm, rig, () => base.emit(), guides)
      const moved = placePawn(rig, pawn, arm, spring, api.probe ?? undefined)
      head.wrote(rig.armPose.orientation)
      return moved
    },
    update(delta = 0) {
      api.advance(delta)
      return api.place()
    },
  }
  const guides = () => api.guides
  const head = createHead(rig.pose, surface, base, api)
  const keys = trackPawnKeys(surface, base, () => (api.input ? null : route))
  base.onPause(api.release)
  base.undo(() => {
    api.release()
    spring?.dispose()
  })
  return api
}
