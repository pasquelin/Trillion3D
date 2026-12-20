import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import type { WorldControls } from '../camera.ts'
import type { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { CONTROL_SETTINGS } from './controlsSettings.ts'
import { controlSettingAccessors, type ControlSettings } from './controlsAccessors.ts'
import type { CharacterSettings } from '../characterAccessors.ts'
import { controlTargets, noVehicle, type CharacterSource } from './controlTargets.ts'
import type { Guides } from '../../../modules/guides/engine.ts'
import { noAvatar } from './armChecks.ts'
import { families } from '../../host/families.ts'
import { avatarKind, type AvatarTarget } from '../../../modules/avatar/engine.ts'
import { controllerSlot, controlState, type ControlState, type HandsDeps } from './controlsSlot.ts'
import { createControlsLoop, type ControlsLoop } from './controlsLoop.ts'
import { possession, type Possession } from './possession.ts'
import { freeLock } from '../../../camera/controls/look.ts'
import { avatarSwitch, type AvatarSwitch } from '../../../modules/avatar/life/engine.ts'

/** `possess`, `unpossess` and a `kind` written over `state` (`possession.ts`): the one check of a
 *  kind asked with an avatar in hand (`refused`: `NO_VEHICLE`, `NO_AVATAR`), a kind taken asking its
 *  first frame — one written not —, an avatar let go released by the avatar family's part, which alone
 *  made what holds it (`AvatarHands.release`). */
function handsOf(
  state: ControlState,
  rebuild: () => void,
  invalidate: () => void,
  hasVehicle: () => boolean,
  report: (error: unknown) => void,
) {
  const switchTo = (kind: WorldControls, written?: boolean) => {
    state.kind = kind
    rebuild()
    // The camera goes to what was taken: its first frame is asked.
    if (!written && state.enabled) invalidate()
  }
  const refused = (kind: WorldControls, avatar: unknown) =>
    kind === 'vehicle' && !hasVehicle()
      ? noVehicle()
      : kind === 'avatar' && !avatar
        ? noAvatar()
        : null
  return possession(state, switchTo, refused, (avatar) => state.hands?.release(avatar), report)
}

/** The handle's own members: the controller's kind, whether it listens, its target. The pointer
 *  lock on `surface` is the handle's, not its controller's: a kind or an avatar changed keeps it. */
function steering(
  state: ControlState,
  standingTarget: Vector3,
  invalidate: () => void,
  hands: Possession,
  surface: HTMLElement,
) {
  return {
    /** Which controller steers the camera; set another name to switch. Set, it lets go of what
     *  `possess` took; `'avatar'` is `possess`'s alone, refused with `NO_AVATAR` with no avatar in hand,
     *  `'vehicle'` with `NO_VEHICLE` with no vehicle (`possession.ts`). */
    get kind() {
      return state.kind
    },
    set kind(next: WorldControls) {
      hands.kind(next)
    },
    /**
     * Whether the controller listens to the mouse and keyboard and moves the camera. `false`
     * pauses it — no input, no `update` — without remaking it: velocity, footing, stride,
     * orientation and turn are kept, and `true` resumes exactly where it stopped. `false` lets go
     * of the pointer lock on the canvas, which a `kind` written or a `possess` keeps.
     */
    get enabled() {
      return state.enabled
    },
    set enabled(on: boolean) {
      if (on === state.enabled) return
      state.enabled = on
      state.current?.pause(!on)
      if (on) invalidate()
      else freeLock(surface)
    },
    /** The point a pivot controller turns around. */
    get target(): Vector3 {
      return state.current?.target ?? standingTarget
    },
  }
}

/** The handle's step and lifetime: whether the world steps it, its `update`, a new camera followed,
 *  its end, the pointer lock on `surface` let go with it. */
function lifetime(
  state: ControlState,
  loop: ControlsLoop,
  rebuild: () => void,
  camera: () => Camera,
  end: () => void,
  surface: HTMLElement,
) {
  return {
    /** Whether the world's loop calls `update` ahead of each frame, before `world.beforeFrame`
     *  hooks. `false` hands the step to the page, which calls `update` from such a hook, as
     *  often and over whatever sub-steps it integrates; the world then never steps it. */
    get autoUpdate() {
      return loop.autoUpdate
    },
    set autoUpdate(on: boolean) {
      loop.autoUpdate = on
    },
    /** Integrates a steered controller over `delta` seconds — an avatar's camera placed after its
     *  body —; a pivot one re-reads its pose, and an orbit turns by `autoRotate`. A paused
     *  controller does nothing. */
    update(delta = 0) {
      loop.update(delta)
      loop.place?.()
    },
    /** The world's camera changed: the controller follows it — the character, in hand or let go
     *  while an avatar is, keeps its body and places the new camera; any other is made again on it. */
    follow() {
      if (!state.hands?.follow(camera())) rebuild()
    },
    /** Stops the controller and removes its listeners from the canvas, the pointer lock let go,
     *  the avatar in hand let go and told — what its callback throws reported, never stopping it; a
     *  family on its way makes none once it comes, nothing is taken in hand or made after, and the
     *  loop holds nothing of it. */
    dispose() {
      state.waiting = false
      freeLock(surface)
      end()
      state.hands?.end()
      state.current?.dispose()
      state.current = null
      loop.fit()
    },
  }
}

/** The controller in hand: the one in place, or the character let go. */
const controllerInHand = (state: ControlState) =>
  (state.hands?.parked ?? state.current) as Record<string, unknown> | null

/** The character's readings of the controller in place, or of the character let go; zero for any
 *  other. */
const characterReads = (state: ControlState) => {
  const read = (name: string) => controllerInHand(state)?.[name] as ArrayLike<number> | undefined
  return {
    /** Character only: the body's velocity in metres per second, a copy; zero otherwise. */
    get velocity(): Vector3 {
      const v = read('velocity')
      return v ? new Vector3(v[0], v[1], v[2]) : new Vector3()
    },
    /** Character only: whether the feet are on a floor; `false` for any other controller. */
    get onGround(): boolean {
      return controllerInHand(state)?.onGround === true
    },
    /** Character only: the stride's phase in radians, a foot striking at 0 and π; 0 otherwise. */
    get stride(): number {
      return (controllerInHand(state)?.stride as number | undefined) ?? 0
    },
    /** Character only: the yaw the body faces, radians from −Z towards −X as the head's — the walk
     *  asked, its velocity or the look, by `bodyFacing` —; 0 otherwise. */
    get bodyYaw(): number {
      return (controllerInHand(state)?.bodyYaw as number | undefined) ?? 0
    },
    /** Character only: where the last update drew the body's feet, a copy — the camera on an arm
     *  is not the eye —; zero otherwise. */
    get feet(): Vector3 {
      const at = read('feet')
      return at ? new Vector3(at[0], at[1], at[2]) : new Vector3()
    },
  }
}

/** `world.controls.possess`, `unpossess` and `avatar` (`possession.ts`). */
const possessing = (state: ControlState, hands: Possession) => ({
  possess: hands.possess,
  unpossess: hands.unpossess,
  /** What is in hand: `'character'`, an avatar, or `null` for none. */
  get avatar(): AvatarTarget | null {
    return state.kind === 'character' ? 'character' : state.avatar
  },
})

/** What the controller in place acts on (`controlTargets`); the avatar family's part — made with the
 *  first controller of the character or an avatar, so once the family has come, never fetching it —
 *  hands them theirs. */
const binding =
  (state: ControlState, targets: () => ReturnType<typeof controlTargets>, deps: HandsDeps) =>
  (live: Record<string, unknown> | null) => {
    targets().bind(live)
    if (!live || !avatarKind(state.kind)) return
    state.hands ??= families.avatar.get()!.createAvatarHands(state, deps)
    state.hands.bind(live)
  }

/** The loop of each handle (`controlsLoop.ts`), kept off its public members. */
const loops = new WeakMap<object, ControlsLoop>()

/** The world's loop's step of `controls` (`ControlsLoop`): looked up once, when the world is made. */
export const controlsLoop = (controls: object) => loops.get(controls)!

/** The controller each handle holds in hand (`controlsInHand`), kept off its public members. */
const inHand = new WeakMap<object, () => Record<string, unknown> | null>()

/** The controller `controls` holds in hand at this moment — the character or an avatar let go
 *  while one is possessed (`AvatarHands.parked`), else the one in place —: what pushes the grass's
 *  blades where no physics runs (`../grassPushers.ts`). None for a handle of no world. */
export const controlsInHand = (controls: object) => inHand.get(controls)?.() ?? null

/** The avatar module's word on each handle (`avatarSwitch`), kept off its public members. */
const avatarSwitches = new WeakMap<object, AvatarSwitch>()

/** The avatar module's word on `controls` (`AvatarSwitch`), which the world's avatar life is bound to:
 *  looked up once, when the world is made. */
export const controlsAvatarSwitch = (controls: object) => avatarSwitches.get(controls)!

/**
 * `world.controls`: the controller driving the world's camera from the canvas, live. Changing
 * `kind` releases the one in place and makes the next; `enabled` pauses it; a gesture redraws;
 * `possess` takes the character or an avatar in hand (`possession.ts`).
 *
 * THE LIMITS AND SPEEDS BELONG TO THE HANDLE, not to the controller in place: a write is kept,
 * handed to the live controller when it has that setting, and handed again to every controller
 * `kind` makes later. A controller without that setting ignores it — the distances bound the
 * pivot controllers (orbit, trackball, pan-zoom), the angles and `autoRotate` the orbit alone;
 * `movementSpeed` drives flight and first person, `lookSpeed` those two, the character and an avatar,
 * `minPitch` and `maxPitch` first person, the character and an avatar, the turn speeds, the stick inputs,
 * `inputResponse`, `autoForward` and `pointerLook` flight, `rotateSpeed` and `zoomSpeed` the pivot controllers, the body,
 * speeds, jump and hooks the character, `input` the character and an avatar — so a page may set them before or after it picks its
 * controller. The arm camera (`arm…`) is the character's, or while an avatar is in hand that avatar's
 * own (`Avatar.arm`). The character's body is Jolt's, in the world's physics, and meets the
 * simulation's bodies (`physics` below); until the physics runs it stands where it was put. A cruising flight or a turning orbit moves on every frame, so the
 * handle asks for the first one, as for an `input` asking a move, and for a setting
 * that moves the camera of what the player drives (its body, head or arm camera); a paused controller,
 * or any other kind, leaves the scene still. The character and an avatar are the avatar family's
 * (`../../host/families.ts`): made at the first frame once it has come, the world's frames drawn
 * meanwhile with the camera where it stands; a session opening loads it with its scene. While the
 * world's avatar module is off, none is made and its family is neither fetched nor waited for, the
 * camera standing where it stood: the kind, the possession and the settings are kept, and its start
 * makes the controller again (`../../../modules/avatar/life/life.ts`).
 */
export function worldControlsHandle(
  initial: WorldControls,
  camera: () => Camera,
  surface: HTMLElement,
  invalidate: () => void,
  physics: CharacterSource | null = null,
  guides: () => Guides | null = () => null,
  /** Where an avatar's callback that throws is told: the world's `diagnostic.error`. */
  report: (error: unknown) => void = (error) => console.error('[trillion3d] world.controls', error),
) {
  if (initial === 'avatar') throw noAvatar()
  const state = controlState(initial)
  const standingTarget = new Vector3(),
    settings = { ...CONTROL_SETTINGS }
  const deps = { lost: () => hands.lost(), physics, guides, report }
  const bind = binding(state, () => targets, deps)
  const { setting, rebuild, read } = controllerSlot(
    state,
    camera,
    surface,
    invalidate,
    bind,
    standingTarget,
    settings,
    () => loop.fit(),
  )
  const loop = createControlsLoop(state, rebuild, settings)
  const rebind = () => {
    bind(state.current as Record<string, unknown> | null)
    invalidate()
  }
  const targets = controlTargets(physics, rebind, () => state.kind === 'vehicle', report)
  // The world's physics started or stopped: the character's body and an avatar's probe follow it.
  physics?.watch(rebind)
  const hasVehicle = () => !!targets.accessors.vehicle
  const hands = handsOf(state, rebuild, invalidate, hasVehicle, report)
  rebuild()
  const handle = joined(
    steering(state, standingTarget, invalidate, hands, surface),
    lifetime(state, loop, rebuild, camera, hands.end, surface),
  )
  // The settings are accessors of their own module; they join the handle as accessors, live.
  type Kept = ControlSettings & CharacterSettings & typeof targets.accessors
  const controls = joined(
    handle,
    controlSettingAccessors(read, setting),
    targets.accessors,
    characterReads(state),
    possessing(state, hands),
  ) as typeof handle & Kept & ReturnType<typeof characterReads> & ReturnType<typeof possessing>
  loops.set(controls, loop)
  inHand.set(controls, () => controllerInHand(state))
  avatarSwitches.set(controls, avatarSwitch(state, rebuild, loop.fit, invalidate, deps.lost))
  return controls
}
