import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
/** A second, ms: the span the refresh clock judges over (`../refreshClock.ts`). */
export const SECOND_MS = 1000
/** 60 Hz, the slowest display the engine draws for: the refresh assumed before the display's is
 *  measured (`scaleControl.ts`), the main thread's frame past which it chokes
 *  (`../../diagnostic/time/frameProfile.ts`), and the share loading takes of it while the session's
 *  first image is withheld (`../loop/firstImage.ts`). */
export const FALLBACK_REFRESH_MS = SECOND_MS / 60
/** The images a GPU time is waited for before the timer counts as silent (`scaleTick.ts`), and
 *  the interactive loop's first display frames, held to measure the refresh on (`scaleControl.ts`,
 *  `measuring`). */
export const HISTORY = 16,
  PERIOD = 8
/** A memory cap (`createTargetCap`) holds the targets an eighth of the display below the refused
 *  ones. */
const ALLOCATION_STEP = 8
/** `scale` up to the next eighth of the display: the steps a memory cap lowers the targets by
 *  (`createTargetCap`), and those the default fraction's guard asks them at above its fraction
 *  (`scaleGuard.ts` `ceiling`). */
export const allocationOf = (scale: number) =>
  Math.ceil(scale * ALLOCATION_STEP - 1e-9) / ALLOCATION_STEP

/** Writes the display the page is on into `into`; true when it changed. Read at each frame:
 *  another size or pixel ratio (a window moved to another screen) resets what was measured on the
 *  last one. Numbers compared in place, no key made a frame. */
export function displayMoved(into: { width: number; height: number; ratio: number }) {
  const screen = globalThis.screen,
    width = screen ? screen.width : 0,
    height = screen ? screen.height : 0,
    ratio = screen ? globalThis.devicePixelRatio : 0
  if (width === into.width && height === into.height && ratio === into.ratio) return false
  into.width = width
  into.height = height
  into.ratio = ratio
  return true
}

/** The display the page is on now. */
export function currentDisplay() {
  const display = { width: 0, height: 0, ratio: 0 }
  displayMoved(display)
  return display
}

/**
 * The scale the render targets are made at, under the render-scale controller
 * (`scaleControl.ts`): the bounds' maximum, whatever the scale drawn in their top-left corner —
 * allocated once at the maximum, since resizing them pops —, under the cap the GPU budget set at the view size it was learnt at (`lower`): the
 * targets one eighth below the refused ones while the view keeps that size, until `lift` says the
 * room came back. Fields, stored in place.
 */
export function createTargetCap(max: number) {
  const at = { made: max, cap: Infinity, view: '' }
  const targets = joined({
    /** The scale the targets of a `view` size are made at, the bounds' `max` at most. */
    allocated(max: number, view: string) {
      at.made = Math.min(max, view === at.view ? at.cap : Infinity)
      return at.made
    },
    /** The budget refused the targets of the `view` size: the cap one eighth below them, which the
     *  controller's scale must hold under too; NaN at the bounds' `min`, where none is below. */
    lower(min: number, view: string) {
      const below = at.made - 1 / ALLOCATION_STEP
      if (below < allocationOf(min) - 1e-9) return Number.NaN
      at.cap = at.made = below
      at.view = view
      return below
    },
    /** The room came back: no cap. */
    lift() {
      at.cap = Infinity
    },
    /** Other bounds: the targets at their `max`, no cap. */
    reset(max: number) {
      at.made = max
      at.cap = Infinity
    },
    /** Whether a cap holds the targets below the bounds' maximum. */
    get capped() {
      return at.cap !== Infinity
    },
  })
  return targets
}
