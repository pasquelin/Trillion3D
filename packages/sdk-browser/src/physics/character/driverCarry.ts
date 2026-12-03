/**
 * The character's drive handed from the worker of a session to the one opened in its place on new
 * envelopes (`../session/sessionCarry.ts`): the body made there at the page's feet moves on as it
 * moved — in the air at the speed it rose or fell, its jump still held, on its floor at its pace —
 * where a body made anew stands still. Its capsule's crouch is the module's, which the next step
 * tells again.
 */
import type { CharacterMode } from '../../../../sdk-core/src/collision/characterModes.ts'
import type { DriverState } from './driverState.ts'

/** What a driver hands the one of a session opened in its place (`carryOf`). */
export interface CharacterCarry {
  /** The drive's velocity, m/s relative to its floor, whether it stands on one, and its jump
   *  (`CharacterDrive`). */
  velocity: number[]
  grounded: boolean
  jumpPressed: boolean
  jumpWas: boolean
  jumpHeld: number
  jumpCount: number
  jumpForce: number
  /** How it moves, its floor's velocity, and whether it is still settling on its first floor
   *  (its landing then reports none). */
  mode: CharacterMode
  ground: number[]
  settling: boolean
}

/** What `state`'s body hands on, or null when it has none. */
export function carryOf({ settings, drive, mode, ground, settling }: DriverState) {
  if (!settings) return null
  const { grounded, jumpPressed, jumpWas, jumpHeld, jumpCount, jumpForce } = drive
  const carry: CharacterCarry = {
    ...{ velocity: Array.from(drive.velocity), grounded },
    ...{ jumpPressed, jumpWas, jumpHeld, jumpCount, jumpForce },
    ...{ mode, ground: Array.from(ground), settling },
  }
  return carry
}

/** `carry` taken on by the body `state` just made, in the gravity it was told. */
export function takeCarry(state: DriverState, carry: CharacterCarry) {
  const { velocity, mode, ground, settling, ...drive } = carry
  Object.assign(state.drive, drive)
  state.drive.velocity.set(velocity)
  state.ground.set(ground)
  ;[state.mode, state.settling] = [mode, settling]
}
