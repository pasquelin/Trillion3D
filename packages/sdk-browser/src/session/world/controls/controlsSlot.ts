import type { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { worldControls, type WorldControls } from '../camera.ts'
import type { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import type { CONTROL_SETTINGS, ControlSetting, Controller } from './controlsSettings.ts'
import { givenMoves, type CharacterControlInput } from '../../../camera/controls/characterGiven.ts'
import { avatarKind, avatarRound, type Avatar } from '../../../modules/avatar/engine.ts'
import { families } from '../../host/families.ts'
import { CHARACTER_ARM_DEFAULTS } from '../../../../../sdk-core/src/collision/armCameraSettings.ts'
import { armOf } from './possession.ts'
import type { ViewTargetEyes } from '../../../physics/session/engine.ts'
import type { CharacterSource } from './controlTargets.ts'
import type { Guides } from '../../../modules/guides/engine.ts'

/**
 * The two halves of a step of `world.controls` as the world's loop runs them
 * (`frames/frames.ts`): `update` ahead of the frame — the input, a body, any other controller
 * whole — and `place` once the frame's animation and physics drew what an arm hangs from; `place`
 * is none for a controller with no arm, so a world with no avatar steps only `update`. Plain fields,
 * chosen again each time the controller in place changes (`fit`).
 */
export interface ControlsLoop {
  /** `world.controls.autoUpdate`: whether the world's loop steps the controls. */
  autoUpdate: boolean
  /** Whether the world's loop steps them by the real seconds (`world.controls.realTime`,
   *  `stepsRealTime`), else the world's. */
  readonly realTime: boolean
  update(delta: number): void
  place: (() => void) | undefined
  /** The eyes of the avatar in hand — the character's included —, which the physics streams around
   *  (`ViewTargetEyes`); none for any other controller, the camera being the view target. */
  eyes: ViewTargetEyes | undefined
  /** The controller in place changed — or none is, the controls disposed —: the halves that fit
   *  it, nothing advanced yet, nothing held of the one before. */
  fit(): void
  /** Whether the controls wait for the avatar family (`ControlState.waiting`): a session opening
   *  meanwhile loads it with its scene (`familyUse.ts`); no frame waits for it. */
  readonly waiting: boolean
}

/** What the avatar family's part of the controls asks of the handle (`createAvatarHands`): an avatar
 *  whose body left the world let go of (`lost`), the physics an avatar's arm sweeps in, the guides
 *  an arm draws its markers with, where what a page's callback throws is told (`report`, the
 *  world's `diagnostic.error`). */
export interface HandsDeps {
  lost(): void
  physics: CharacterSource | null
  guides(): Guides | null
  report(error: unknown): void
}

/**
 * THE AVATAR FAMILY'S PART OF `world.controls` (`modules/avatar/avatarHands.ts`), made once a controller
 * of the character or an avatar is: what a world that plays neither never fetches nor steps — the character
 * let go while an avatar is in hand (`park`, `resume`, `parked`, `end`), an avatar let go released
 * (`release`), the arm of the controller in place worked out again at a write and whether that
 * write moves the camera of what the player drives (`heard`), what an avatar's controller and the
 * character are handed — the avatar, its arm and probe, the world's guides, where a page's callback
 * that throws is told — (`bind`), a new camera followed (`follow`), the halves of the loop an avatar
 * steps (`fit`).
 */
export interface AvatarHands {
  readonly parked: Controller | null
  end(): void
  park(leaving: Controller | null): boolean
  resume(): Controller | null
  release(avatar: Avatar): void
  heard(name: string): boolean
  bind(live: Record<string, unknown>): void
  follow(camera: Camera): boolean
  fit(loop: ControlsLoop): void
}

/** The controller in place and how it is steered: which kind, whether it listens, whether it waits
 *  for its family and the family's round it hears (`round`, `hear`), whether the controls were
 *  disposed, the avatar family's part of them once it has come; and what `possess` holds
 *  (`possession.ts`): the avatar in hand while `kind` is `'avatar'`, the kind it took the controls
 *  from — which `unpossess` gives back —, and whether the body in hand was seen in a world — once
 *  it leaves it the avatar is let go, a controller made again meanwhile (a new camera) forgetting
 *  nothing. While the world's avatar module is off (`avatarsOff`, `modules/avatar/life/life.ts`), the
 *  character and an avatar are held as declared: none made, none waited for, nothing fetched. */
export type ControlState = {
  kind: WorldControls
  enabled: boolean
  current: Controller | null
  waiting: boolean
  round: Promise<void> | null
  disposed: boolean
  hands: AvatarHands | null
  avatar: Avatar | null
  before: WorldControls | null
  seen: boolean
  avatarsOff: boolean
}

/** The state of controls of `kind`, listening, nothing made yet, nothing in hand, the avatar module
 *  running. */
export const controlState = (kind: WorldControls): ControlState => ({
  ...{ kind, enabled: true, current: null, waiting: false, round: null, disposed: false },
  ...{ hands: null, avatar: null, before: null, seen: false, avatarsOff: false },
})

/** The settings of the arm camera: a possessed avatar's own while one is in hand, and what the
 *  controller in place works its arm out of again at a write (`AvatarHands.heard`). */
export const ARM_SETTINGS: ReadonlySet<string> = new Set(Object.keys(CHARACTER_ARM_DEFAULTS))

/** Whether the controller in place moves on its own — cruising, a stick input held, a turn, a
 *  character's input asking a walk, a jump or a crouch — or a setting changed moves the camera of
 *  what the player drives (`placed`, `AvatarHands.heard`), and so is sent its first frame; the ones
 *  after follow from its own `change`. */
const wake = (
  state: ControlState,
  invalidate: () => void,
  live: Record<string, unknown>,
  placed?: boolean,
) => {
  const moving = live.autoForward === true || live.pitchInput || live.yawInput || live.rollInput
  const asked = givenMoves(live.input as CharacterControlInput | null | undefined)
  if (state.enabled && (moving || asked || live.autoRotate || placed)) invalidate()
}

/** Lets go of the controller in place: disposed, unless the avatar family keeps it — the character
 *  let go while an avatar is taken (`AvatarHands.park`). */
function leave(state: ControlState) {
  const leaving = state.current
  state.current = null
  if (!state.hands?.park(leaving)) leaving?.dispose()
}

/** The controller of `state.kind`: the character kept standing, taken again (`AvatarHands.resume`);
 *  or one made; or none while the avatar family it needs is on its way, its round heard (`hear`).
 *  No frame waits for it meanwhile. The avatar module off, the character and an avatar are made none and
 *  waited for by no round: their family is never asked. */
function take(state: ControlState, make: () => Controller | null, invalidate: () => void) {
  const resumed = state.hands?.resume() ?? null
  const held = state.avatarsOff && avatarKind(state.kind)
  state.current = resumed ?? (held ? null : make())
  state.waiting = !state.current && !held && avatarKind(state.kind)
  if (state.waiting) hear(state, invalidate)
  return resumed
}

/** The avatar family's round the controls wait on (`avatarRound`), started unless one is under way and
 *  heard once: come, it asks a frame (`invalidate`) while they still wait, which makes their
 *  controller (`controlsLoop.ts`); refused, nothing — the family told it once. The controls wait on:
 *  a rebuild then — a kind or a possession set, a new camera — starts the next round, heard in
 *  turn, the one asker of the family on the controls' side. */
function hear(state: ControlState, invalidate: () => void) {
  const round = avatarRound()
  if (round === state.round) return
  state.round = round
  void round.then(() => state.waiting && families.avatar.arrived && invalidate())
}

/** The settings kept, handed on to the controller in place and to each one `kind` makes, and the
 *  controller made again — the character let go while an avatar is in hand kept standing, taken again
 *  —, `made` told each time. */
export function controllerSlot(
  state: ControlState,
  camera: () => Camera,
  surface: HTMLElement,
  invalidate: () => void,
  bindTargets: (live: Record<string, unknown> | null) => void,
  standingTarget: Vector3,
  settings: Record<ControlSetting, unknown>,
  made: () => void,
) {
  /** The arm a write of `name` reaches: the avatar's in hand, from the call that took it — its
   *  controller made or not —, else the kept settings. */
  const holder = (name: string): Record<string, unknown> =>
    state.avatar && ARM_SETTINGS.has(name) ? (armOf(state.avatar) as never) : settings
  /** Hands every kept setting to the controller in place, where it has them; an arm works its
   *  plan out of them. */
  const bound = (live: Controller) => {
    const fields = live as unknown as Record<string, unknown>
    for (const name of Object.keys(settings) as ControlSetting[])
      if (name in fields) fields[name] = settings[name]
    bindTargets(fields)
    live.armChanged?.()
    wake(state, invalidate, fields)
  }
  const setting = <K extends ControlSetting>(name: K, value: (typeof CONTROL_SETTINGS)[K]) => {
    const kept = holder(name),
      changed = kept[name] !== value
    kept[name] = value
    const live = state.current as Record<string, unknown> | null
    if (live && (name in live || kept !== settings)) {
      if (kept === settings) live[name] = value
      const placed = state.hands?.heard(name)
      wake(state, invalidate, live, changed && placed)
    }
    // A pivot controller re-reads its pose under the new setting, and redraws if it moved.
    if (state.enabled && state.current?.target) state.current.update?.()
  }
  const make = () => worldControls(state.kind, camera(), surface) as Controller | null
  /** Readies the controller just put in place: paused or not, its settings and targets bound. */
  const ready = (current: Controller, resumed: Controller | null) => {
    current.pause(!state.enabled)
    bound(current)
    resumed?.resume?.()
    if (current.target) {
      current.target.copy(standingTarget)
      if (state.enabled) current.update?.()
    }
    if (!resumed) current.addEventListener('change', invalidate)
  }
  const rebuild = () => {
    // Disposed, the controls make nothing more: no listener on the canvas of a world gone.
    if (state.disposed) return
    standingTarget.copy(state.current?.target ?? standingTarget)
    leave(state)
    const resumed = take(state, make, invalidate)
    if (state.current) ready(state.current, resumed)
    made()
  }
  return { setting, rebuild, read: (name: ControlSetting) => holder(name)[name] }
}
