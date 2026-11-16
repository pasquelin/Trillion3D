import type { ArmCameraSettings } from '../../../../../sdk-core/src/collision/armCameraSettings.ts'
import { ARM_CAMERA_DEFAULTS } from '../../../../../sdk-core/src/collision/armCameraDefaults.ts'
import type { Avatar, AvatarTarget } from '../../../modules/avatar/engine.ts'
import type { WorldControls } from '../camera.ts'
import type { ControlState } from './controlsSlot.ts'
import { checkTarget, keptArmValue } from './armChecks.ts'

/** Each avatar's own arm (`Avatar.arm`), made whole from Unreal's defaults the first time it is taken
 *  or written — its settings checked by `possess` (`checkTarget`), its points copied
 *  (`keptArmValue`) — and kept for the next. */
const arms = new WeakMap<Avatar, ArmCameraSettings>()

/** The arm of `avatar`, kept across its possessions. */
export function armOf(avatar: Avatar) {
  let arm = arms.get(avatar)
  if (arm) return arm
  const kept: Record<string, unknown> = { ...ARM_CAMERA_DEFAULTS }
  for (const [name, value] of Object.entries(avatar.arm ?? {}))
    if (value !== undefined) kept[name] = keptArmValue(name, value)
  arms.set(avatar, (arm = kept as unknown as ArmCameraSettings))
  return arm
}

/** What a change reads and leaves (`ControlState`): the kind, the avatar in hand, the kind before. */
type Hand = Pick<ControlState, 'kind' | 'avatar' | 'before'>

/** A change: the hand it leaves, whether the controls of its kind are made again (`remake`) and
 *  whether it is a kind written, which asks no frame (`written`); `null`, nothing to change. */
type Change = (Hand & { remake: boolean; written: boolean }) | null

/** The one check of a kind with `avatar` in hand (`NO_VEHICLE`, `NO_AVATAR`). */
type Refused = (kind: WorldControls, avatar: Avatar | null) => Error | null

/** `possess(target)` over `hand`: the one in hand again changes nothing; the kind before the first
 *  possession is kept for `unpossess`. */
const possessed =
  (target: AvatarTarget) =>
  (hand: Hand): Change => {
    const avatar = target === 'character' ? null : target,
      kind = avatar ? 'avatar' : 'character'
    if (kind === hand.kind && avatar === hand.avatar) return null
    return { kind, avatar, before: hand.before ?? hand.kind, remake: true, written: false }
  }

/** `unpossess` over `hand` — `lost`, its avatar's body gone —: back to the kind before the first
 *  possession, or to none where that kind cannot be made again once lost; with nothing taken,
 *  nothing. */
const unpossessed =
  (refused: Refused, lost: boolean) =>
  (hand: Hand): Change => {
    let kind = hand.before
    if (kind === null) return null
    const refusal = refused(kind, null)
    if (refusal && !lost) throw refusal
    if (refusal) kind = 'none'
    return { kind, avatar: null, before: null, remake: kind !== hand.kind, written: false }
  }

/** `kind = next` over `hand`: the avatar in hand let go, the kind before forgotten; `'avatar'` is the
 *  avatar's in hand, which it keeps. */
const written =
  (refused: Refused, next: WorldControls) =>
  (hand: Hand): Change => {
    const refusal = refused(next, hand.avatar)
    if (refusal) throw refusal
    if (next === 'avatar') return null
    return { kind: next, avatar: null, before: null, remake: true, written: true }
  }

/** Calls the page's `call`: what it throws is reported (`report`, the world's
 *  `diagnostic.error`), never the end of the change that called it. */
const told = (report: (error: unknown) => void, call: () => void) => {
  try {
    call()
  } catch (error) {
    report(error)
  }
}

/** What a change does over `state`: the avatar let go has its input released (`release`) and is told
 *  (`onUnpossessed`) while it is still the one in hand, the avatar taken told (`onPossessed`) once it
 *  is and its controls made (`switchTo`); a change asked while one is under way — from those
 *  callbacks — waits until it and its callbacks are through (`later`), checked at its call against
 *  the hand it will apply to (`planned`). */
function changes(
  state: ControlState,
  switchTo: (kind: WorldControls, written?: boolean) => void,
  refused: Refused,
  release: (avatar: Avatar) => void,
  report: (error: unknown) => void,
) {
  /** While a change is under way, the hand the changes asked so far leave, those asked from its
   *  callbacks waiting (`later`); `null` with none under way. */
  let planned: Hand | null = null,
    leaving: Avatar | null = null
  const later: NonNullable<Change>[] = []
  /** Lets go of the avatar in hand: its input released, then told, still in hand. */
  const letGo = () => {
    const held = state.avatar
    if (!held || held === leaving) return
    leaving = held
    release(held)
    told(report, () => held.onUnpossessed?.())
    leaving = null
    state.avatar = null
  }
  /** Leaves `to`: the avatar before let go, the one taken in hand, its controls made, then told;
   *  nothing past the avatar let go once the controls are disposed — before, or from its callback.
   *  Refused by the time it applies — what it needs taken away since it was asked —, it is reported:
   *  nothing changed before the avatar is let go; after, what its `onUnpossessed` took away leaves the
   *  controls to none, as a avatar lost with its kind before gone (`unpossessed`). */
  const apply = (to: NonNullable<Change>) => {
    const late = refused(to.kind, to.avatar)
    if (late) return report(late)
    const taken = to.avatar !== state.avatar ? to.avatar : null
    if (to.avatar !== state.avatar) letGo()
    if (state.disposed) return
    const gone = refused(to.kind, to.avatar)
    if (gone) report(gone)
    state.avatar = to.avatar
    state.before = to.before
    if (taken) state.seen = false
    if (to.remake) switchTo(gone ? 'none' : to.kind, to.written)
    if (taken) told(report, () => taken.onPossessed?.())
  }
  const ask = (change: (hand: Hand) => Change) => {
    const to = change(planned ?? state)
    if (!to) return
    if (planned) return void later.push((planned = to))
    planned = to
    try {
      for (let next: Change = to; next; next = later.shift() ?? null) apply(next)
    } finally {
      planned = null
      later.length = 0
    }
  }
  return { ask, letGo }
}

/**
 * `world.controls.possess`, `unpossess` and a `kind` written, Unreal's
 * and `UnPossess`: each is checked at its call — `checkTarget`'s refusals and `refused`'s
 * (`NO_VEHICLE`, `NO_AVATAR`), the avatar family come or not —, one avatar in hand at a time, each change
 * done as `changes` says. A callback reads the hand Unreal's does at that point: inside
 * `onUnpossessed`, `UnPossessed`'s `GetAvatar()`, the avatar let go; inside `onPossessed`,
 * `ReceivePossess`'s, the avatar taken. A change asked from them applies once the change under way and
 * its callbacks are through, in the order asked, so no callback reads a hand not yet or no longer its
 * own, and the last asked wins: a avatar respawned from `onUnpossessed` is the one in hand, every avatar
 * told `onPossessed` told `onUnpossessed` once. What a callback throws is reported, the change going
 * on. Once the controls are disposed (`end`) — from a callback too — nothing is taken nor told taken.
 */
export function possession(
  state: ControlState,
  switchTo: (kind: WorldControls, written?: boolean) => void,
  refused: Refused,
  release: (avatar: Avatar) => void,
  report: (error: unknown) => void,
) {
  const { ask, letGo } = changes(state, switchTo, refused, release, report)
  return {
    /**
     * Takes `target` in hand: `'character'` plays the engine's character (the `'character'`
     * controls), a avatar its body, its input and its arm (the `'avatar'` controls). The player's keys,
     * pointer and `input` then reach it alone, and the camera stands on its arm. The avatar in hand
     * before is let go; the character let go keeps standing where it was, taken again as it stood.
     * Taking the one in hand again does nothing. A target that is neither is refused with
     * `INVALID_AVATAR`. Taken at the call, its controller is made once the avatar family has come; while
     * the world's avatar module is off (`world.modules.set('avatar', false)`), it is taken all the same
     * and its controller made once the module runs.
     */
    possess(target: AvatarTarget) {
      checkTarget(target)
      ask(possessed(target))
    },
    /** Lets the avatar in hand go and gives the controls back to the kind in place before the first
     *  `possess` (the character, standing where it was, if it was the character — kept as it is
     *  when it is the one in hand); with nothing in hand, nothing. The vehicle controls with no
     *  vehicle left are refused with `NO_VEHICLE`, the avatar kept in hand. */
    unpossess: () => ask(unpossessed(refused, false)),
    /** `world.controls.kind = next`, refused with `NO_VEHICLE` or `NO_AVATAR` at the call. */
    kind: (next: WorldControls) => ask(written(refused, next)),
    /** The body of the avatar in hand left the world: the controls go back as `unpossess` gives them,
     *  as Unreal's avatar being destroyed is unpossessed (`DetachFromControllerPendingDestroy`) — to
     *  none where the kind before cannot be made again, as its controller is left with no avatar. */
    lost: () => ask(unpossessed(refused, true)),
    /** The controls disposed: the avatar in hand let go and told, the controls none — nothing in
     *  hand, nothing to give back —, nothing taken after. */
    end() {
      state.disposed = true
      letGo()
      state.kind = 'none'
      state.before = null
    },
  }
}

/** What `possession` returns. */
export type Possession = ReturnType<typeof possession>
