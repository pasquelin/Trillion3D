import {
  controllerState,
  createChangeGate,
  createControlBase,
  live,
} from '../../camera/controls/base.ts'
import { controlPose, type ControlPose } from '../../camera/controls/pose.ts'
import { createHead, HEAD_DEFAULTS, headLock, type PersonHead } from '../../camera/controls/look.ts'
import { createCharacterEye } from '../../../../sdk-core/src/collision/characterEye.ts'
import {
  HUMAN_BODY,
  type CharacterBodyFactory,
  type CharacterSettings,
} from '../../../../sdk-core/src/collision/characterSettings.ts'
import type { CharacterMode } from '../../../../sdk-core/src/collision/characterModes.ts'
import { createBodySlot, trackCharacterKeys } from '../../camera/controls/characterInput.ts'
import { createRestingBody } from '../../camera/controls/restingBody.ts'
import {
  advanceCharacter,
  createCharacterBuffers,
  characterEyes,
  followCharacter,
  hearCharacterArm,
  placeCharacter,
  restCharacter,
  resumeCharacter,
  updateCharacter,
  type CharacterRig,
} from './characterUpdate.ts'
import { ARM_DEFAULTS, type CharacterArmSettings } from '../../camera/controls/characterArm.ts'
import type { CharacterControlInput } from '../../camera/controls/characterGiven.ts'
import type { CameraControlBase, ControlCamera } from '../../camera/controls/types.ts'
import { createArmCamera } from './armCamera.ts'
import type { ArmControls } from './armControls.ts'
import type { Guides } from '../guides/engine.ts'
import { rethrow, type Report } from './pageCalls.ts'

/**
 * A CHARACTER, seen through its eyes: a body with mass that walks, runs, jumps and falls, and
 * collides with the bodies of the world's physics as an upright capsule.
 *
 * The pointer turns the head as in first person (`../../camera/controls/look.ts`). The keys, by
 * `KeyboardEvent.code` so every keyboard layout plays the same keys: W/S or the up and down arrows
 * walk forward and back, A/D or the side arrows strafe, Space jumps, C crouches
 * (`canCrouch`); in water the body swims where the head looks, Space rising and the crouch key sinking,
 * and with `flying` set it flies so. The body does not start
 * or stop at once: on a floor it gathers speed by `maxAcceleration` and brakes by
 * `groundFriction` and `brakingDecelerationWalking`; it keeps its momentum in the air, rises and falls under the world's gravity times `gravityScale`,
 * climbs ledges up to `stepHeight`, slides along walls and stands on
 * slopes up to `maxSlope`
 * (`sdk-browser/src/physics/character/characterDriver.ts`, `sdk-core/src/collision/characterDrive.ts`).
 *
 * The camera is the eye, `eyeHeight` above the feet, bobbing with the stride by `headBob` and
 * dipping on a landing by `landingDip` (`sdk-core/src/collision/characterEye.ts`); both ride on
 * the eye after the body's step and never move the body. The camera stands on the engine's one
 * arm camera (`../../camera/controls/characterArm.ts`, `armCamera.ts`), hung from the eye, from
 * `armPivot` in the body's frame — its feet turned by the look's yaw alone — or from a node
 * (`armParent`, a bone): with `armLength` above 0 it stands behind, seen from outside, the pointer
 * turning the arm round the body and the keys walking where it looks. A host that moves the camera
 * itself teleports the body's eye there, at rest, the camera on the eye or on the arm. A game hands
 * the body its walk in place of the keys through `input`
 * (`../../camera/controls/characterGiven.ts`). A still character — grounded, no speed, no key, no dip left, the arm at rest — emits nothing, so
 * the scene stays still.
 */
export interface CharacterCameraControls
  extends CameraControlBase, PersonHead, CharacterSettings, CharacterArmSettings {
  /** The body's velocity in metres per second, live: `[x, y, z]`, y up. */
  readonly velocity: Readonly<Float64Array>
  /** The feet where the last update drew the body, metres, live: `[x, y, z]`, where a model of
   *  the character stands. */
  readonly feet: Readonly<Float64Array>
  /** What the game hands the body in place of the keys, read at each update; `null` (the default)
   *  reads the keys. */
  input: CharacterControlInput | null
  /** Whether the feet are on a floor. */
  readonly onGround: boolean
  /** The yaw the body faces, radians from −Z towards −X as the head's, live: turned at each update
   *  toward what `bodyFacing` asks, at most `bodyTurnSpeed` a second; where a model of the
   *  character is drawn turned. Asked nothing, the body keeps it. */
  readonly bodyYaw: number
  /** How the body moves now: `walking`, `falling`, `swimming` or `flying`. */
  readonly mode: CharacterMode
  /** Whether the body is crouched. */
  readonly crouched: boolean
  /** The stride's phase in radians, in [0, 2π): one foot strikes at 0, the other at π. */
  readonly stride: number
  /** Called on landing with the downward speed, in metres per second: a sound, a shake. */
  onLand: ((impact: number) => void) | null
  /** Called when the body leaves the ground on a jump. */
  onJump: (() => void) | null
  /** Lives `delta` seconds; returns whether the camera moved, and emits `change` when it did. */
  update(delta?: number): boolean
}

/** What the character makes once its members are, which read them: its eye, its events, its head,
 *  its keys and its arm camera. */
function characterParts(
  api: CharacterCameraControls & { guides: Guides | null; report: Report },
  pose: ControlPose,
  surface: HTMLElement,
  base: ReturnType<typeof createControlBase>,
  slot: CharacterRig['slot'],
  buffers: ReturnType<typeof createCharacterBuffers>,
) {
  const eye = createCharacterEye(api)
  // The page's hooks: what they throw is the world's (`api.report`), never the end of the step.
  const events = {
    onLand(impact: number) {
      eye.land(impact)
      try {
        api.onLand?.(impact)
      } catch (error) {
        api.report(error)
      }
    },
    onJump() {
      try {
        api.onJump?.()
      } catch (error) {
        api.report(error)
      }
    },
  }
  const head = createHead(pose, surface, base, api)
  const keys = trackCharacterKeys(surface, base, slot, () => !api.input)
  // An answer of the arm's sweep that moves the camera asks for a frame.
  const arm = createArmCamera(
    api,
    buffers,
    () => base.emit(),
    () => api.guides,
  )
  base.undo(arm.dispose)
  return { eye, events, head, keys, arm }
}

/** A controller, as its module makes it. */
type CharacterApi = CharacterCameraControls &
  ArmControls & { guides: Guides | null; report: Report }

/** The members of a rig its parts bring (`characterParts`), made once the rig is bound. */
type CharacterParts = keyof ReturnType<typeof characterParts>

/** The members a controller answers live (`CHARACTER_READS`), apart from its literal. */
type LiveReads = 'velocity' | 'feet' | 'onGround' | 'mode' | 'crouched' | 'stride' | 'bodyYaw'

/** Each controller's rig: what its live reads read (`CHARACTER_READS`). */
const rigs = controllerState<CharacterRig>()

/** What a character controller answers live — its body's velocity, feet, floor, mode, crouch and
 *  facing, its eye's stride, its physics —, by functions made once for every controller and
 *  reading its rig (`controllerState`). */
const CHARACTER_READS: PropertyDescriptorMap = {
  velocity: live(function () {
    return rigs.of(this).slot.body.velocity
  }),
  feet: live(function () {
    return rigs.of(this).feet
  }),
  onGround: live(function () {
    return rigs.of(this).slot.body.onGround
  }),
  mode: live(function () {
    return rigs.of(this).slot.body.mode ?? 'falling'
  }),
  crouched: live(function () {
    return rigs.of(this).slot.body.crouched ?? false
  }),
  stride: live(function () {
    return rigs.of(this).eye.stride
  }),
  bodyYaw: live(function () {
    return rigs.of(this).facing.yaw
  }),
  // Kept off the public type, and off `Object.keys`: what makes the body of the world's physics
  // when it runs (`world.controls` hands it over) — the physics worker's virtual character, which
  // meets every body of the simulation; `null` leaves the body standing where it is. The body keeps
  // its place across the switch.
  physics: {
    get(this: object) {
      return rigs.of(this).slot.physics
    },
    set(this: CharacterCameraControls, next: CharacterBodyFactory | null) {
      const { slot } = rigs.of(this)
      if (next === slot.physics) return
      const [x, y, z] = slot.body.feet
      slot.body.dispose?.()
      slot.physics = next
      slot.body = next ? next(this) : createRestingBody()
      slot.body.place(x, y, z)
    },
  },
}

export function createCharacterCameraControls(
  camera: ControlCamera,
  surface: HTMLElement,
): CharacterCameraControls {
  const pose = controlPose(camera),
    base = createControlBase()
  const buffers = createCharacterBuffers()
  const gate = createChangeGate(base, 7)
  const slot = createBodySlot()
  // Every setting in one literal: one added after would make each setting the arm reads a lookup.
  const made: Omit<CharacterApi, LiveReads> = {
    ...base.api,
    ...HUMAN_BODY,
    object: pose.object,
    ...HEAD_DEFAULTS,
    ...ARM_DEFAULTS,
    ...{ onLand: null, onJump: null, input: null, guides: null, report: rethrow },
    ...headLock(() => rig.head),
    update: (delta = 0) => updateCharacter(rig, delta),
    advance: (delta) => advanceCharacter(rig, delta),
    place: () => placeCharacter(rig),
    rest: (delta) => restCharacter(rig, delta),
    resume: () => resumeCharacter(rig),
    armChanged: () => hearCharacterArm(rig),
    eyes: (out) => characterEyes(rig, out),
    follow: (next, placed) => followCharacter(rig, next, placed),
  }
  const api = Object.defineProperties(made, CHARACTER_READS) as CharacterApi
  // Bound to its rig before its parts are made: a part that reads a live member finds its body.
  const rig = { api, pose, slot, gate, ...buffers } as Omit<
    CharacterRig,
    CharacterParts
  > as CharacterRig
  rigs.bind(api, rig)
  base.undo(() => slot.body.dispose?.())
  // A paused controller lets go of its keys: a body elsewhere must hear it.
  base.onPause(() => slot.body.advance(0, { wishX: 0, wishZ: 0 }))
  Object.assign(rig, characterParts(api, pose, surface, base, slot, buffers))
  return api
}
