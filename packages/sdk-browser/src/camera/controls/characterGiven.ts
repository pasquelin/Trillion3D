import { cutWish, inFluid, pitchSine, type BodyInput } from './characterInput.ts'
import { yawWalk } from './math.ts'
import type { CharacterMode } from '../../../../sdk-core/src/collision/characterModes.ts'

/**
 * WHAT A GAME HANDS THE CHARACTER IN PLACE OF ITS KEYS (`world.controls.input`): a gamepad's stick,
 * a rebound key, a script's walk. While it is set the keys are not read — W, Space, C do nothing —
 * and `null` hands them back. It is read at each update, so the page writes it in place each frame
 * or sets a new one; setting it wakes a still world.
 *
 * The walk wish is the stick along the head's yaw (`right`, `forward`, as the keys) plus a wish
 * along the world's axes (`wishX`, `wishZ`, Unreal's `AddMovementInput`, a script walking toward a
 * point), the two added and cut to a length of 1. A shorter wish is an analog walk: half a stick
 * gathers half the acceleration up to half the top speed, never under `minAnalogWalkSpeed`.
 */
export interface CharacterControlInput {
  /** Walk wish to the right of the head's yaw, -1 (left) to 1, as D and A. @defaultValue 0 */
  right?: number
  /** Walk wish ahead along the head's yaw, -1 (back) to 1, as W and S. @defaultValue 0 */
  forward?: number
  /** Walk wish along the world's x, -1 to 1 (Unreal's `AddMovementInput`). @defaultValue 0 */
  wishX?: number
  /** Walk wish along the world's z, -1 to 1. @defaultValue 0 */
  wishZ?: number
  /** Swimming or flying: the wish upward, -1 (sink) to 1 (rise), as Space and C; left out, `jump`
   *  rises and `crouch` sinks, as the keys do. */
  up?: number
  /** As Space: going from false to true between two updates jumps; held, it keeps a jump of
   *  `jumpMaxHoldTime` rising. @defaultValue false */
  jump?: boolean
  /** As C: the body crouches where `canCrouch`. @defaultValue false */
  crouch?: boolean
}

/** `value` where it is a finite number, else 0. */
export const finite = (value: number | undefined) => (Number.isFinite(value) ? value! : 0)

/** Whether `given` asks the body for anything: a wish, a jump or a crouch. */
export const givenMoves = (given: CharacterControlInput | null | undefined) =>
  !!given &&
  (!!finite(given.right) ||
    !!finite(given.forward) ||
    !!finite(given.wishX) ||
    !!finite(given.wishZ) ||
    !!finite(given.up) ||
    given.jump === true ||
    given.crouch === true)

/**
 * The body's input from what the game gives (`CharacterControlInput`): the stick turned by the
 * head's `yaw` (radians from −Z towards −X) into `wish`, its length kept (`yawWalk`, analog), the
 * world's wish added; in a fluid the stick's `forward` takes the head's pitch from `orientation`
 * and `up` rises, as the keys do; the whole cut to a length of 1.
 */
export function readGivenInput(
  input: BodyInput,
  wish: Float64Array,
  given: CharacterControlInput,
  orientation: Float64Array,
  mode: CharacterMode | undefined,
  yaw: number,
) {
  const forward = finite(given.forward)
  yawWalk(wish, yaw, finite(given.right), forward, true)
  input.wishX = wish[0] + finite(given.wishX)
  input.wishZ = wish[1] + finite(given.wishZ)
  input.jump = given.jump === true
  input.crouch = given.crouch === true
  input.wishY = 0
  if (inFluid(mode)) {
    const rise = given.up === undefined ? +input.jump - +input.crouch : finite(given.up)
    input.wishY = forward * pitchSine(orientation) + rise
  }
  cutWish(input)
}
