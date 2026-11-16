import { createChangeGate, createControlBase } from '../../camera/controls/base.ts'
import { controlPose, type ControlPose } from '../../camera/controls/pose.ts'
import { createHead, HEAD_DEFAULTS, headLock, type PersonHead } from '../../camera/controls/look.ts'
import type { CameraControlBase, ControlCamera } from '../../camera/controls/types.ts'
import type { CharacterControlInput } from '../../camera/controls/characterGiven.ts'
import type { ArmCameraSettings } from '../../../../sdk-core/src/collision/armCameraSettings.ts'
import type { ArmProbe } from '../../../../sdk-core/src/collision/characterSettings.ts'
import { yawPitchQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import { createArmCamera, type ArmCamera } from './armCamera.ts'
import { quaternionRotator } from './armRotation.ts'
import { createArmBuffers, hangingFrom, nodeMount } from './armMount.ts'
import type { ArmControls } from './armControls.ts'
import type { Guides } from '../guides/engine.ts'
import { avatarRoute, trackAvatarKeys, type AvatarRoute } from './avatarInput.ts'
import { followPose } from './followPose.ts'
import { rethrow, type Report } from './pageCalls.ts'
import type { Avatar } from './avatar.ts'

/**
 * A AVATAR IN THE PLAYER'S HAND (`world.controls.possess`), Unreal's over an
 *: the pointer turns the look (its control rotation, set to the avatar's turn when taken), the
 * keys or the game's `input` reach the avatar's vehicle or driver (`avatarInput.ts`), and the camera
 * stands on the avatar's arm camera (`armCamera.ts`), hung from its body where the frame draws it.
 */
export interface AvatarCameraControls extends CameraControlBase, PersonHead, ArmControls {
  /** The avatar in hand; the world's controls set it once, before the first step. */
  avatar: Avatar | null
  /** Its arm camera's settings, read live; the world's controls set them with the avatar. */
  arm: ArmCameraSettings | null
  /** What the game hands the avatar in place of the keys; `null` reads the keys. */
  input: CharacterControlInput | null
  /** Lives `delta` seconds and places the camera; returns whether it moved. */
  update(delta?: number): boolean
  /** Lets go of what the avatar holds of the player's input: a vehicle's pedals released. */
  release(): void
}

/** The controls and what the world's controls set on them (`AvatarHands.bind`), kept off the public
 *  type: the world's guides, the probe its physics answers through the avatar's body, where what the
 *  avatar's `drive` throws is told. */
type AvatarApi = AvatarCameraControls & {
  guides: Guides | null
  probe: ArmProbe | null
  report: Report
}

/** What a avatar's camera is placed with each frame. */
type AvatarRig = ReturnType<typeof createArmBuffers> & {
  pose: ControlPose
  gate: ReturnType<typeof createChangeGate>
  /** The look the head turned to, and the camera's numbers the gate compares — none until the
   *  first placing (`NaN`). */
  orientation: Float64Array
  moved: Float64Array
  /** The seconds lived since the camera was last placed. */
  owed: number
  /** Whether the arm's mount walked the body's world matrix the last time it hung from it — at the
   *  first advance, at the last placing —, which the eyes read (`avatarEyes`). */
  mounted: boolean
}

/** The look starts as the avatar is turned (Unreal's `SetControlRotation(GetActorRotation())`):
 *  written to the camera, which the head reads back as a host's turn. */
function takeTurn(rig: AvatarRig, avatar: Avatar) {
  const { mount, armPose, pose, orientation } = rig
  nodeMount(rig, avatar.body, null, true)
  rig.mounted = true
  const [pitch, yaw] = mount.parent.rotator
  pose.readPosition(armPose.position)
  pose.write(armPose.position, yawPitchQuaternion(orientation, yaw, pitch))
}

/** Places the camera on `spring` hung from the avatar's body or `armParent`, over the seconds owed;
 *  returns whether it moved. */
function placeAvatar(
  rig: AvatarRig,
  avatar: Avatar,
  arm: ArmCameraSettings,
  spring: ArmCamera,
  probe?: ArmProbe,
) {
  const { mount, armPose, pose, orientation, moved } = rig,
    { plan } = spring,
    parent = hangingFrom(rig, arm.armParent)
  rig.mounted = !parent
  nodeMount(rig, parent ?? avatar.body, arm.armPivot, plan.readsParent)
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

/** The avatar's eyes (Unreal's `GetActorEyesViewPoint`): its body's origin where the last frame placed
 *  it, its world matrix as the arm's mount walked it (`AvatarRig.mounted`) — the chain walked once a
 *  frame —, else walked here, the arm hung elsewhere; `false` with no avatar. */
function avatarEyes(rig: AvatarRig, avatar: Avatar | null, out: Float64Array) {
  const body = avatar?.body
  if (!body) return false
  if (!rig.mounted) body.updateWorldMatrix(true, false)
  const m = body.matrixWorld.elements
  for (let k = 0; k < 3; k++) out[k] = m[12 + k]
  return true
}

/** The world's camera changed to `camera`: the avatar's pose reads and writes it, its `object` with it;
 *  in hand (`placed`), it is written where the avatar placed the last — once it has placed one —, so the
 *  head never takes it for a host's turn. */
function followAvatar(
  rig: AvatarRig,
  api: { object: ControlPose['object'] },
  camera: ControlCamera,
  placed: boolean,
) {
  const { pose, moved } = rig
  followPose(pose, camera)
  api.object = pose.object
  if (placed && !Number.isNaN(moved[0])) pose.write(moved.subarray(0, 3), moved.subarray(3))
}

/** A avatar's rig over `camera`: the head's turn is the arm's look itself. */
function createAvatarRig(camera: ControlCamera, base: ReturnType<typeof createControlBase>): AvatarRig {
  const buffers = createArmBuffers()
  return {
    ...buffers,
    ...{ pose: controlPose(camera), gate: createChangeGate(base, 7), owed: 0, mounted: false },
    ...{ orientation: buffers.mount.look.quaternion, moved: new Float64Array(7).fill(NaN) },
  }
}

export function createAvatarCameraControls(
  camera: ControlCamera,
  surface: HTMLElement,
): AvatarCameraControls {
  const base = createControlBase(),
    rig = createAvatarRig(camera, base)
  let route: AvatarRoute | null = null,
    spring: ArmCamera | null = null
  const api: AvatarApi = {
    ...base.api,
    object: rig.pose.object,
    ...HEAD_DEFAULTS,
    ...headLock(() => head),
    ...{ avatar: null, arm: null, input: null, guides: null, probe: null, report: rethrow },
    /** A setting of its arm was written: the arm works its plan out again. */
    armChanged: () => spring?.heard(),
    eyes: (out) => avatarEyes(rig, api.avatar, out),
    /** Lets go of what the avatar held — a vehicle's pedals released —, as Unreal's
     * drops its input before telling the avatar. */
    release: () => route?.release(),
    follow: (next, placed) => followAvatar(rig, api, next, placed),
    advance(delta: number) {
      const { avatar } = api
      if (!avatar) return
      if (!route) {
        takeTurn(rig, avatar)
        route = avatarRoute(avatar, api.report)
      }
      head.turn(rig.orientation)
      route.step(api.input, keys, delta)
      rig.owed += delta
    },
    place() {
      const { avatar, arm } = api
      if (!avatar || !arm) return false
      spring ??= createArmCamera(arm, rig, () => base.emit(), guides)
      const moved = placeAvatar(rig, avatar, arm, spring, api.probe ?? undefined)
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
  const keys = trackAvatarKeys(surface, base, () => (api.input ? null : route))
  base.onPause(api.release)
  base.undo(() => {
    api.release()
    spring?.dispose()
  })
  return api
}
