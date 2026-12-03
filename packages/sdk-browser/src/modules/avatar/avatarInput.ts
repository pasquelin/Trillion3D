import {
  ADVANCE_ARROW_KEYS,
  axisOf,
  heldAny,
  STRAFE_ARROW_KEYS,
  trackKeys,
} from '../../camera/controls/input.ts'
import type { ControlBase } from '../../camera/controls/base.ts'
import { finite, type CharacterControlInput } from '../../camera/controls/characterGiven.ts'
import type { VehicleInput } from '../../../../sdk-core/src/physics/vehicle/engine.ts'
import type { Report } from './pageCalls.ts'
import type { Avatar, AvatarInput } from './avatar.ts'

/** The jump — a vehicle's handbrake — and the crouch, by `KeyboardEvent.code`. */
const JUMP = 'Space',
  CROUCH = 'KeyC'

/** Every key an avatar may be driven by: the pedals' and the wheel's (`vehicleControls.ts`'s), the
 *  move's. */
const AVATAR_KEYS = [STRAFE_ARROW_KEYS, ADVANCE_ARROW_KEYS, [JUMP], [CROUCH]]

/** Every pedal let go. */
const RELEASED: Readonly<VehicleInput> = { throttle: 0, brake: 0, steer: 0, handbrake: false }

/** The pedals and the wheel the keys held ask for, as the vehicle controls read them
 *  (`vehicleControls.ts`): W or the up arrow the accelerator, S or the down arrow the brake, the
 *  side keys the wheel, Space the handbrake. */
function readPedals(input: VehicleInput, keys: Set<string>) {
  input.throttle = heldAny(keys, ADVANCE_ARROW_KEYS[0]) ? 1 : 0
  input.brake = heldAny(keys, ADVANCE_ARROW_KEYS[1]) ? 1 : 0
  input.steer = axisOf(keys, STRAFE_ARROW_KEYS[0], STRAFE_ARROW_KEYS[1])
  input.handbrake = keys.has(JUMP)
}

/**
 * How the player's input reaches an avatar (`Avatar`): the keys each time they change, the game's input
 * (`world.controls.input`) each step it is set, and a release when the avatar is let go; what the
 * avatar's `drive` throws is reported (`Report`), the step or the release going on. One route a
 * kind of driver: a vehicle's pedals, a page's move; a lot to come adds its own (an aircraft's stick,
 * a boat's helm) beside them.
 */
export interface AvatarRoute {
  /** The keys changed. */
  keys(held: Set<string>): void
  /** A step of `delta` seconds, the game's input given or `null`, the keys held. */
  step(given: CharacterControlInput | null, held: Set<string>, delta: number): void
  /** The avatar is let go: what it held is released. */
  release(): void
}

/** The pedals of `given` (`Avatar.vehicle`): its `forward` the accelerator or, below 0, the brake,
 *  its `right` the wheel, its `jump` the handbrake. */
function givenPedals(input: VehicleInput, given: CharacterControlInput) {
  const forward = finite(given.forward)
  input.throttle = Math.max(0, forward)
  input.brake = Math.max(0, -forward)
  input.steer = finite(given.right)
  input.handbrake = given.jump === true
}

/** A vehicle's route: its pedals from the keys — read as they change, and at the first step without
 *  the game's input (`stale`) — or from the game's input, sent when they change. */
function vehicleRoute(vehicle: NonNullable<Avatar['vehicle']>, report: Report): AvatarRoute {
  const input: VehicleInput = { ...RELEASED },
    sent: VehicleInput = { ...RELEASED }
  let stale = true
  const drive = (pedals: Readonly<VehicleInput>) => {
    try {
      vehicle.drive(pedals)
    } catch (error) {
      report(error)
    }
  }
  const send = () => {
    if (
      input.throttle === sent.throttle &&
      input.brake === sent.brake &&
      input.steer === sent.steer &&
      input.handbrake === sent.handbrake
    )
      return
    Object.assign(sent, input)
    drive(input)
  }
  return {
    keys(held) {
      readPedals(input, held)
      send()
    },
    step(given, held) {
      if (!given && !stale) return
      if (given) givenPedals(input, given)
      else readPedals(input, held)
      stale = !!given
      send()
    },
    release() {
      if (sent.throttle || sent.brake || sent.steer || sent.handbrake) drive({ ...RELEASED })
      Object.assign(sent, RELEASED)
    },
  }
}

/** A move that holds nothing. */
const STILL: Readonly<AvatarInput> = { forward: 0, right: 0, up: 0, jump: false, crouch: false }

/** The move of the keys held. */
function readMove(move: AvatarInput, held: Set<string>) {
  move.forward = axisOf(held, ADVANCE_ARROW_KEYS[0], ADVANCE_ARROW_KEYS[1])
  move.right = axisOf(held, STRAFE_ARROW_KEYS[0], STRAFE_ARROW_KEYS[1])
  move.jump = held.has(JUMP)
  move.crouch = held.has(CROUCH)
  move.up = +move.jump - +move.crouch
}

/** A page's route: the move of the keys — read as they change, and at the first step without the
 *  game's input (`stale`) — or of the game's input, heard at each step. */
function driveRoute(avatar: Avatar & Required<Pick<Avatar, 'drive'>>, report: Report): AvatarRoute {
  const move: AvatarInput = { ...STILL }
  let stale = true
  const drive = (heard: Readonly<AvatarInput>, delta: number) => {
    try {
      avatar.drive(heard, delta)
    } catch (error) {
      report(error)
    }
  }
  return {
    keys: (held) => readMove(move, held),
    step(given, held, delta) {
      if (given) {
        move.forward = finite(given.forward)
        move.right = finite(given.right)
        move.jump = given.jump === true
        move.crouch = given.crouch === true
        move.up = given.up === undefined ? +move.jump - +move.crouch : finite(given.up)
      } else if (stale) readMove(move, held)
      stale = !!given
      drive(move, delta)
    },
    release() {
      // Released once: a move that holds nothing is not sent again.
      if (!(move.forward || move.right || move.up || move.jump || move.crouch)) return
      Object.assign(move, STILL)
      drive({ ...STILL }, 0)
    },
  }
}

/** The route of an avatar that hears nothing: a body the camera follows alone. */
const DEAF: AvatarRoute = { keys() {}, step() {}, release() {} }

/** The route of `avatar`'s input: its vehicle's, its own driver's, or none; what its `drive` throws
 *  told `report`. */
export function avatarRoute(avatar: Avatar, report: Report): AvatarRoute {
  if (avatar.vehicle) return vehicleRoute(avatar.vehicle, report)
  if (avatar.drive) return driveRoute(avatar as Avatar & Required<Pick<Avatar, 'drive'>>, report)
  return DEAF
}

/** The keys an avatar is driven by, by `KeyboardEvent.code`: each change handed to `route()` — `null`
 *  while the game's input stands in their place — and a frame asked, the step that reads them. */
export function trackAvatarKeys(
  surface: HTMLElement,
  base: ControlBase,
  route: () => AvatarRoute | null,
) {
  const keys = trackKeys(
    surface,
    base,
    () => {
      route()?.keys(keys)
      base.emit()
    },
    AVATAR_KEYS,
  )
  return keys
}
