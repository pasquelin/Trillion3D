import type { createChangeGate } from '../../camera/controls/base.ts'
import {
  readInput,
  type BodyInput,
  type BodySlot,
  type CharacterKeys,
} from '../../camera/controls/characterInput.ts'
import { readGivenInput } from '../../camera/controls/characterGiven.ts'
import type { CharacterCameraControls } from './characterControls.ts'
import type { createHead } from '../../camera/controls/look.ts'
import type { ControlPose } from '../../camera/controls/pose.ts'
import type { ControlCamera } from '../../camera/controls/types.ts'
import type { createCharacterEye } from '../../../../sdk-core/src/collision/characterEye.ts'
import { bodyHeading, turnToward } from '../../../../sdk-core/src/collision/characterFacing.ts'
import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import {
  rotateByQuaternion,
  yawPitchQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import type { ArmCamera } from './armCamera.ts'
import { quaternionRotator } from './armRotation.ts'
import { createArmBuffers, hangingFrom, nodeMount } from './armMount.ts'
import { followPose } from './followPose.ts'

/** Where a crouched eye stands over the feet, in halves of the crouched body: its centre and four fifths of its half height above. */
const CROUCHED_EYE = 1.8

/** The buffers a character update writes in place; the head's turn is the arm's look itself. */
export function createCharacterBuffers() {
  const arm = createArmBuffers()
  return {
    at: new Float64Array(3),
    written: new Float64Array(3).fill(NaN),
    orientation: arm.mount.look.quaternion,
    moved: new Float64Array(7),
    input: { wishX: 0, wishY: 0, wishZ: 0, jump: false, crouch: false },
    wish: new Float64Array(2),
    /** Whether the game's input held its jump at the last update: its press is the next that does. */
    given: { jumped: false },
    /** The feet the last update drew the body at. */
    feet: new Float64Array(3),
    /** What the camera's placement reads from the body's last advance: its seconds, owed until the
     *  camera is placed, the head's yaw and the eye's bob. */
    owed: { delta: 0, yaw: 0, bob: 0 },
    /** The yaw the body faces (`bodyYaw`), the head's at its first step (`faced` false before). */
    facing: { yaw: 0, faced: false },
    /** Whether the camera is the eye, worked out at each write of the arm (`hearArm`): the arm
     *  still (`ArmPlan.still`), hung from the eye, following the look. */
    atEye: true,
    /** Taken again (`resumeCharacter`), not advanced since: its first advance takes the camera. */
    taken: false,
    ...arm,
  }
}

/** What an update of the character reads and writes. */
export type CharacterRig = ReturnType<typeof createCharacterBuffers> & {
  api: CharacterCameraControls
  pose: ControlPose
  slot: BodySlot
  head: ReturnType<typeof createHead>
  eye: ReturnType<typeof createCharacterEye>
  keys: CharacterKeys
  events: { onLand(impact: number): void; onJump(): void }
  gate: ReturnType<typeof createChangeGate>
  arm: ArmCamera
}

/** The body's input of this update: the game's where it gives one (`api.input`), its jump pressed
 *  as it goes from false to true, else the keys'. */
function readUpdateInput(rig: CharacterRig, yaw: number) {
  const { api, slot, keys, orientation, input, given } = rig
  if (!api.input) {
    given.jumped = false
    return readInput(input, rig.wish, keys, orientation, slot.body.mode, yaw)
  }
  readGivenInput(input, rig.wish, api.input, orientation, slot.body.mode, yaw)
  if (input.jump && !given.jumped) slot.body.pressJump()
  given.jumped = input.jump
}

/** The eye's height over the feet, crouched or standing. */
const standOf = ({ api, slot }: CharacterRig) =>
  slot.body.crouched ? (api.crouchedHeight / 2) * CROUCHED_EYE : api.eyeHeight

/** Writes the camera's pose through the controller boundary (`ControlPose.write`): at `position`,
 *  turned by `orientation`, framing `target` when it keeps one; emits `change` when it moved. */
function writePose(
  rig: CharacterRig,
  position: Float64Array,
  orientation: Float64Array,
  target?: Float64Array,
) {
  const { pose, written, moved } = rig
  pose.write(position, orientation, target)
  // Copied number by number: a typed array's `set` costs a call each frame.
  for (let k = 0; k < 3; k++) written[k] = moved[k] = position[k]
  for (let k = 0; k < 4; k++) moved[3 + k] = orientation[k]
  return rig.gate(moved)
}

/** The body's own frame, the parent the arm hangs from with no `armParent`: its feet, turned by the
 * head's yaw alone — the body follows the look's yaw. */
function bodyParent(rig: CharacterRig, yaw: number) {
  const { rotator, quaternion } = rig.mount.parent
  rotator[0] = rotator[2] = 0
  rotator[1] = yaw
  yawPitchQuaternion(quaternion, yaw, 0)
}

/** The arm's pivot away from the eye: `armPivot` in the body's frame, lowered on a crouch by as
 *  much as the eye, or the node `parent` (`armParent`), moved by `armPivot` in its frame. */
function pivotOf(rig: CharacterRig, yaw: number, parent: CharacterRig['api']['armParent']) {
  const { api, feet, mount } = rig,
    { pivot } = mount
  if (parent) return nodeMount(rig, parent, api.armPivot, rig.arm.plan.readsParent)
  bodyParent(rig, yaw)
  if (!api.armPivot) return
  const at = api.armPivot
  rotateByQuaternion(
    pivot,
    mount.parent.quaternion,
    at[0],
    at[1] - (api.eyeHeight - standOf(rig)),
    at[2],
  )
  for (let k = 0; k < 3; k++) pivot[k] += feet[k]
}

/** Lives `delta` seconds of the body: a host's move of the camera teleports its eye there, the head
 *  turns, the keys or the game's input walk it, the eye bobs; the camera waits for `placeCharacter`. */
export function advanceCharacter(rig: CharacterRig, delta: number) {
  const { slot, head, eye, at, written, orientation, input, owed } = rig
  if (rig.taken) takeBack(rig)
  rig.pose.readPosition(at)
  if (!sameValues(at, written)) {
    // The host moved the camera: the body's eye goes there, at rest, an arm's lag with it — the eye of the body as it stands now,
    // crouched or not.
    slot.body.place(at[0], at[1] - standOf(rig), at[2])
    rig.arm.snap()
  }
  owed.yaw = head.turn(orientation)
  readUpdateInput(rig, owed.yaw)
  const feet = slot.body.advance(delta, input, rig.events)
  for (let k = 0; k < 3; k++) rig.feet[k] = feet[k]
  faceBody(rig, delta, input, owed.yaw)
  owed.bob = eye.offset(delta, slot.body.velocity, slot.body.onGround)
  owed.delta += delta
}

/** The camera at the eye (`CharacterRig.atEye`): the eye bobbing over the feet, turned as the look,
 *  written as the arm's origin, from which a lag turned on starts. */
function placeAtEye(rig: CharacterRig) {
  const { feet, owed, orientation } = rig,
    { origin } = rig.armPose
  origin[0] = feet[0]
  origin[1] = feet[1] + (standOf(rig) + owed.bob)
  origin[2] = feet[2]
  owed.delta = 0
  rig.arm.rest()
  return writePose(rig, origin, orientation)
}

/** Turns the body toward what `bodyFacing` asks of this step — the walk `wish` asked, its velocity
 *  or the head's `yaw` —, at most `bodyTurnSpeed` (`characterFacing.ts`); at its first step it
 *  stands as the head. */
function faceBody(rig: CharacterRig, delta: number, wish: BodyInput, yaw: number) {
  const { api, facing } = rig
  if (!facing.faced) facing.yaw = yaw
  facing.faced = true
  const aim = bodyHeading(api.bodyFacing, wish.wishX, wish.wishZ, rig.slot.body.velocity, yaw)
  facing.yaw = turnToward(facing.yaw, aim, api.bodyTurnSpeed, delta)
}

/** Places the camera on the arm (`armCamera.ts`) where the last advance left the body, over
 *  the seconds it lived; returns whether the camera moved, and emits `change` when it did. In first
 *  person (`armLength` 0) the arm hangs from the bobbing eye, and the camera frames no point. */
export function placeCharacter(rig: CharacterRig) {
  if (rig.atEye) return placeAtEye(rig)
  const { api, arm, armPose, mount, orientation, owed, slot, feet } = rig,
    { plan } = arm
  if (plan.readsLook) {
    const { rotator } = mount.look
    quaternionRotator(rotator, orientation)
    rotator[1] = owed.yaw
    rotator[2] = 0
  }
  const outside = api.armLength > 0,
    parent = hangingFrom(rig, api.armParent),
    { pivot } = mount
  // The arm hangs from the eye unless it hangs elsewhere; the body's frame is read where the arm
  // follows the body or a pivot turns with it.
  if (parent || api.armPivot || !api.armFollowsLook) pivotOf(rig, owed.yaw, parent)
  if (!parent && !api.armPivot) {
    pivot[0] = feet[0]
    pivot[1] = feet[1] + (standOf(rig) + (outside ? 0 : owed.bob))
    pivot[2] = feet[2]
  }
  arm.place(owed.delta, slot.body.probe)
  owed.delta = 0
  // The camera turned otherwise than the head — an axis held, a lag, the body followed —: the head
  // is told, so as not to take it for a host's turn.
  if (plan.reads || !api.armFollowsLook) rig.head.wrote(armPose.orientation)
  return writePose(rig, armPose.position, armPose.orientation, outside ? armPose.origin : undefined)
}

/** The character's eyes: its eye over the feet the last advance drew, crouched or standing, never
 *  bobbing. */
export function characterEyes(rig: CharacterRig, out: Float64Array) {
  const { feet } = rig
  out[0] = feet[0]
  out[1] = feet[1] + standOf(rig)
  out[2] = feet[2]
  return true
}

/** A setting of the arm was written: the arm's plan is worked out again, and whether the camera is
 *  the eye — still, hung from the eye, following the look. */
export function hearCharacterArm(rig: CharacterRig) {
  const { api, arm } = rig
  arm.heard()
  rig.atEye = arm.plan.still && !api.armParent && !api.armPivot && api.armFollowsLook
}

/** Lives `delta` seconds; returns whether the camera moved, and emits `change` when it did. */
export function updateCharacter(rig: CharacterRig, delta: number) {
  advanceCharacter(rig, delta)
  return placeCharacter(rig)
}

/** A body standing still: no wish, no jump, no crouch. */
const STILL = { wishX: 0, wishY: 0, wishZ: 0, jump: false, crouch: false }

/** Lives `delta` seconds while an avatar is in hand: the body stands or falls, no input, no camera. */
export function restCharacter(rig: CharacterRig, delta: number) {
  const feet = rig.slot.body.advance(delta, STILL, rig.events)
  for (let k = 0; k < 3; k++) rig.feet[k] = feet[k]
  faceBody(rig, delta, STILL, rig.owed.yaw)
}

/** The world's camera changed to `camera`: the character places it from now on, its `object` with
 *  it. In hand (`placed`), it writes into it the place and the turn it wrote last, so the new camera
 *  is its own — never a host's move nor turn —, the body and the look kept; let go, the camera is
 *  its own once it is taken again (`resumeCharacter`). Nothing written yet, the first advance reads
 *  the new camera as any controller's first does. */
export function followCharacter(rig: CharacterRig, camera: ControlCamera, placed: boolean) {
  const { pose, moved, written } = rig
  followPose(pose, camera)
  rig.api.object = pose.object
  if (placed && !rig.taken && !Number.isNaN(written[0]))
    pose.write(moved.subarray(0, 3), moved.subarray(3))
}

/** Taken again: the camera is taken at its first advance (`takeBack`) — none before, as no
 *  controller writes the camera until it has advanced, the camera of a frame it is taken in left
 *  where the one before placed it. */
export function resumeCharacter(rig: CharacterRig) {
  rig.taken = true
}

/** The first advance once taken again: the camera the avatar left is the character's own place, never
 *  a host's move — the body stays where it stood —, and the look is the body's turn, levelled
 *  (`SetControlRotation(GetActorRotation())`): written to the camera, which the head reads back as a
 *  host's turn. The arm snaps. */
function takeBack(rig: CharacterRig) {
  const { pose, written, orientation } = rig
  rig.taken = false
  pose.readPosition(written)
  pose.write(written, yawPitchQuaternion(orientation, rig.owed.yaw, 0))
  rig.arm.snap()
}
