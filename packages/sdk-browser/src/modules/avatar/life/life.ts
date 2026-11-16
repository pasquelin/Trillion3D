import type { ControlState } from '../../../session/world/controls/controlsSlot.ts'
import type { AvatarLife } from '../../../session/world/worldModules.ts'
import { leftWorld, avatarKind } from '../avatarUse.ts'

/** What the avatar module turns of a world's controls (`avatarSwitch`). */
export interface AvatarSwitch {
  start(): void
  stop(): void
}

/**
 * THE AVATAR MODULE'S LIFE IN A WORLD (`AvatarLife`): each turn told to the world's controls
 * (`AvatarSwitch`), bound to them as they are made (`bind`, `WorldModules.bindAvatar`) — after the
 * world's modules, before any word on the module is written, so the start the module heard as they
 * were made had nothing to make.
 */
export function createAvatarLife(): AvatarLife {
  let controls: AvatarSwitch | undefined
  return {
    start: () => controls?.start(),
    stop: () => controls?.stop(),
    bind(next) {
      controls = next
    },
  }
}

/**
 * THE AVATAR MODULE'S WORD ON A WORLD'S CONTROLS (`ControlState.avatarsOff`). The stop gives back what
 * the avatar family made in them: an avatar in hand has its input released and its arm's sweep given
 * back (`AvatarHands.release`), the character let go while an avatar is in hand is disposed
 * (`AvatarHands.end`), that part forgotten, and the controller of the character or the avatar in place
 * disposed — its listeners off the canvas —, the loop holding nothing of it (`fit`); the kind, the
 * avatar in hand — told nothing, still in hand — and every setting kept, the camera where it stood.
 * Meanwhile the controls make no controller of the character nor of an avatar and wait for none
 * (`controlsSlot.ts`, `take`), so nothing of the family is fetched. The start makes the controller
 * of the kind in place again (`rebuild`), as if made then — the family's part made again with it,
 * the family fetched and its controller made once it came where it has not —, and asks its first
 * frame; an avatar whose body left the world while the module was off is let go of first, as its step
 * would have (`lost`): told `onUnpossessed`, the controls back to the kind before, no controller nor
 * sweep made for it. Controls of any other kind are left as they are: a turn neither makes nor
 * disposes them.
 */
export function avatarSwitch(
  state: ControlState,
  rebuild: () => void,
  fit: () => void,
  invalidate: () => void,
  lost: () => void,
): AvatarSwitch {
  return {
    stop() {
      if (state.avatarsOff) return
      state.avatarsOff = true
      const { hands, avatar } = state
      state.hands = null
      if (avatar) hands?.release(avatar)
      hands?.end()
      if (!avatarKind(state.kind)) return
      state.current?.dispose()
      state.current = null
      state.waiting = false
      fit()
    },
    start() {
      if (!state.avatarsOff) return
      state.avatarsOff = false
      if (!avatarKind(state.kind)) return
      if (leftWorld(state)) return lost()
      rebuild()
      if (state.enabled) invalidate()
    },
  }
}
