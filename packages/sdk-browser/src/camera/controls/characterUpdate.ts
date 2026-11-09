import type { createChangeGate } from './base.ts'
import { readInput, type BodySlot, type CharacterKeys } from './characterInput.ts'
import { readGivenInput } from './characterGiven.ts'
import type { createCharacterArm } from './characterArm.ts'
import type { CharacterCameraControls } from './characterControls.ts'
import type { createHead } from './look.ts'
import type { ControlPose } from './pose.ts'
import type { createCharacterEye } from '../../../../sdk-core/src/collision/characterEye.ts'
import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'

/** Where a crouched eye stands over the feet, in halves of the crouched body: its centre and four fifths of its half height above. */
const CROUCHED_EYE = 1.8

/** The buffers a character update writes in place. */
export function createCharacterBuffers() {
  return {
    at: new Float64Array(3),
    written: new Float64Array(3).fill(NaN),
    orientation: new Float64Array(4),
    moved: new Float64Array(7),
    input: { wishX: 0, wishY: 0, wishZ: 0, jump: false, crouch: false },
    wish: new Float64Array(2),
    /** Whether the game's input held its jump at the last update: its press is the next that does. */
    given: { jumped: false },
    /** The feet the last update drew the body at. */
    feet: new Float64Array(3),
    /** The eye the arm hangs from, and the pose at the arm's end, as the last update put them: flat
     *  numbers, written to the camera through `pose.write` alone (`pose.ts`). */
    pivot: new Float64Array(3),
    armEnd: { position: new Float64Array(3), orientation: new Float64Array(4) },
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
  arm: ReturnType<typeof createCharacterArm>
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
  written.set(position)
  moved.set(position)
  moved.set(orientation, 3)
  return rig.gate(moved)
}

/** The camera on the arm behind the eye (`characterArm.ts`): the head told what it wrote, so a
 *  held pitch is not taken for a host's turn. */
function onArm(rig: CharacterRig, yaw: number, delta: number) {
  const { arm, armEnd, pivot, orientation, slot } = rig
  pivot.set(rig.feet)
  pivot[1] += standOf(rig)
  arm.pose(pivot, orientation, yaw, delta, slot.body, armEnd)
  rig.head.wrote(armEnd.orientation)
  return writePose(rig, armEnd.position, armEnd.orientation, pivot)
}

/** Lives `delta` seconds; returns whether the camera moved, and emits `change` when it did. */
export function updateCharacter(rig: CharacterRig, delta: number) {
  const { api, slot, head, eye, at, written, orientation, input } = rig
  rig.pose.readPosition(at)
  if (!sameValues(at, written)) {
    // The host moved the camera: the body's eye goes there, at rest, an arm's lag with it.
    slot.body.place(at[0], at[1] - api.eyeHeight, at[2])
    rig.arm.snap()
  }
  const yaw = head.turn(orientation)
  readUpdateInput(rig, yaw)
  rig.feet.set(slot.body.advance(delta, input, rig.events))
  const offset = eye.offset(delta, slot.body.velocity, slot.body.onGround)
  if (api.armLength > 0) return onArm(rig, yaw, delta)
  // At the eye the arm has no pivot to lag: once it stretches, its lag starts there.
  rig.arm.snap()
  rig.pivot.set(rig.feet)
  rig.pivot[1] += standOf(rig) + offset
  return writePose(rig, rig.pivot, orientation)
}
