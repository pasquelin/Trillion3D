import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { avatarKind } from './avatarUse.ts'
import type { ControlSetting, Controller } from '../../session/world/controls/controlsSettings.ts'
import {
  ARM_SETTINGS,
  type ControlState,
  type HandsDeps,
  type AvatarHands,
} from '../../session/world/controls/controlsSlot.ts'
import type { Avatar } from './avatar.ts'
import { armOf } from '../../session/world/controls/possession.ts'
import { avatarSteps } from './avatarSteps.ts'

/** What a character holds that places nothing by itself: its hooks, and its input, judged by the
 *  moves it asks (`session/world/controls/controlsSlot.ts`'s `wake`). */
const UNPLACED: ReadonlySet<string> = new Set<ControlSetting>(['input', 'onLand', 'onJump'])

/**
 * THE AVATAR FAMILY'S PART OF `world.controls` (`AvatarHands`), made by the handle once a controller of
 * the character or an avatar is: the character let go while an avatar is in hand, kept standing — paused
 * and deaf to the game's input — and taken again as it stood, disposed once the kind is neither an
 * avatar nor the character (`park`, `resume`, `end`); an avatar let go released — what it held of the
 * input, its arm's sweep — (`release`); a new camera followed by the character, in hand or let go,
 * and by an avatar in hand (`follow`); the arm worked out again at a write, and whether the write moves
 * the camera of what the player drives (`heard`); what an avatar's controller and the character are
 * handed (`bind`); the halves of the world's loop an avatar steps (`avatarSteps.ts`).
 * The possession is the core's (`session/world/controls/possession.ts`). A world that never plays
 * the character nor an avatar makes none, and steps none of it.
 */
export function createAvatarHands(state: ControlState, deps: HandsDeps): AvatarHands {
  const { physics, guides, report } = deps
  const hold = { parked: null as Controller | null }
  return {
    get parked() {
      return hold.parked
    },
    park(leaving) {
      // The character alone is taken again (`resume`): it stands while an avatar is in hand.
      const parks = !!leaving?.resume && state.kind === 'avatar'
      if (parks) {
        leaving.pause(true)
        ;(leaving as { input: unknown }).input = null
        hold.parked = leaving
      }
      if (hold.parked && !avatarKind(state.kind)) this.end()
      return parks
    },
    resume() {
      const resumed = state.kind === 'character' ? hold.parked : null
      if (resumed) hold.parked = null
      return resumed
    },
    end() {
      hold.parked?.dispose()
      hold.parked = null
    },
    follow(camera: Camera) {
      hold.parked?.follow?.(camera, false)
      const { current } = state
      current?.follow?.(camera, true)
      return !!current?.follow
    },
    release(avatar: Avatar) {
      state.current?.release?.()
      physics?.unprobe?.(avatar.body)
    },
    heard(name) {
      // The arm works out what its frames branch on at the write, never in a frame.
      if (ARM_SETTINGS.has(name)) state.current?.armChanged?.()
      return avatarKind(state.kind) && !UNPLACED.has(name)
    },
    bind(live) {
      if ('guides' in live) live.guides = guides()
      if ('report' in live) live.report = report
      const { avatar } = state
      if (!avatar || !('avatar' in live)) return
      live.avatar = avatar
      live.arm = armOf(avatar)
      live.probe = physics?.probe?.(avatar.body) ?? null
    },
    fit: avatarSteps(state, hold, deps.lost),
  }
}
