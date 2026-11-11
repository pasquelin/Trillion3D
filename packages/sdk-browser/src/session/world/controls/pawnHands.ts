import type { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { pawnKind } from '../../../camera/pawn/pawnUse.ts'
import { CHARACTER_ARM_DEFAULTS } from '../../../../../sdk-core/src/collision/springArmSettings.ts'
import type { ControlSetting, Controller } from './controlsSettings.ts'
import type { ControlState, HandsDeps, PawnHands } from './controlsSlot.ts'
import type { Pawn } from '../../../camera/pawn/pawn.ts'
import { armOf } from './possession.ts'
import { pawnSteps } from './pawnSteps.ts'

/** The settings of the spring arm, which the controller in place works its arm out of again. */
const ARM: ReadonlySet<string> = new Set(Object.keys(CHARACTER_ARM_DEFAULTS))

/** What a character holds that places nothing by itself: its hooks, and its input, judged by the
 *  moves it asks (`controlsSlot.ts`'s `wake`). */
const UNPLACED: ReadonlySet<string> = new Set<ControlSetting>(['input', 'onLand', 'onJump'])

/**
 * THE PAWN FAMILY'S PART OF `world.controls` (`PawnHands`), made by the handle once a controller of
 * the character or a pawn is: the character let go while a pawn is in hand, kept standing — paused
 * and deaf to the game's input — and taken again as it stood, disposed once the kind is neither a
 * pawn nor the character (`park`, `resume`, `end`); a pawn let go released — what it held of the
 * input, its arm's sweep — (`release`); a new camera followed by the character, in hand or let go,
 * and by a pawn in hand (`follow`); the arm worked out again at a write, and whether the write moves
 * the camera of what the player drives (`heard`); what a pawn's controller and the character are
 * handed (`bind`); the halves of the world's loop a pawn steps (`pawnSteps.ts`).
 * The possession is the core's (`possession.ts`). A world that never plays the character nor a pawn
 * makes none, and steps none of it.
 */
export function createPawnHands(state: ControlState, deps: HandsDeps): PawnHands {
  const { physics, guides, report } = deps
  const hold = { parked: null as Controller | null }
  return {
    get parked() {
      return hold.parked
    },
    park(leaving) {
      // The character alone is taken again (`resume`): it stands while a pawn is in hand.
      const parks = !!leaving?.resume && state.kind === 'pawn'
      if (parks) {
        leaving.pause(true)
        ;(leaving as { input: unknown }).input = null
        hold.parked = leaving
      }
      if (hold.parked && !pawnKind(state.kind)) this.end()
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
    release(pawn: Pawn) {
      state.current?.release?.()
      physics?.unprobe?.(pawn.body)
    },
    heard(name) {
      // The arm works out what its frames branch on at the write, never in a frame.
      if (ARM.has(name)) state.current?.armChanged?.()
      return pawnKind(state.kind) && !UNPLACED.has(name)
    },
    bind(live) {
      if ('guides' in live) live.guides = guides()
      if ('report' in live) live.report = report
      const { pawn } = state
      if (!pawn || !('pawn' in live)) return
      live.pawn = pawn
      live.arm = armOf(pawn)
      live.probe = physics?.probe?.(pawn.body) ?? null
    },
    fit: pawnSteps(state, hold, deps.lost),
  }
}
