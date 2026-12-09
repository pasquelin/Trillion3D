import { alignUp } from '../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { MIN_RENDER_SCALE } from '../../../../sdk-core/src/runtime/qualityNames.ts'
import { displayResolutionFraction } from './displayResolutionFraction.ts'
/**
 * The render scale a page asks: the fraction of the display, per axis, the image is drawn at before
 * temporal antialiasing rebuilds it to the display. Absent, the default for the display's
 * resolution (`displayResolutionFraction`), held while the frames show 30 images a second: the
 * image is the same moving or still; below, the controller lowers it to hold them, toward its floor
 * (`autoFloor`), and gives it back as the cost falls (`RenderScaleBounds.guarded`) — never where
 * the world's clock is its own (a fixed time step, a reference: `governs`), where it is fixed.
 * `'auto'` lets the frame budget choose it between the controller's floor (`autoFloor`) and that
 * default; `{ min, max }` bounds that choice (`max` that default, `min` that floor when absent), a
 * number fixes it — 1, the display's own size. A fixed scale, `max` and `min` are kept within
 * `MIN_RENDER_SCALE` (a third, the coarsest resolution mode's) and 1.
 */
export type RenderScale = number | 'auto' | { min?: number; max?: number }

/** What a page's `RenderScale` asks, in `[MIN_RENDER_SCALE, 1]`: the controller's bounds, or one
 *  scale (`min` = `max`) when it is fixed. `guarded`: the engine's own fraction, the page asking
 *  none — drawn at `max` while the frames show 30 images a second, lowered toward `min` only to
 *  hold them (`scaleAim.ts` `aimScale`). */
export interface RenderScaleBounds {
  auto: boolean
  min: number
  max: number
  guarded?: true
}

/** A fraction in `[least, 1]`; `fallback` when absent or not a number. What a page asks is kept at
 *  `MIN_RENDER_SCALE` (`qualityNames.ts`) at least, so every resolution mode draws at its own. */
const clampScale = (value: number | undefined, fallback: number, least = MIN_RENDER_SCALE) =>
  value === undefined || Number.isNaN(value) ? fallback : clamp(value, least, 1)

/** The least scale the engine picks of its own: half the display per axis. The display's default fraction is kept at it at least, so a display denser
 *  than 3840×2160 draws half of itself per axis, and the controller's floor is at most it. */
const ENGINE_LEAST = 0.5

/** The least the controller draws at on a display whose default fraction is `fallback`, where the
 *  page names no minimum: the lesser of `ENGINE_LEAST` and half the default's pixels (`√½` of it
 *  per axis) — 0.5 on a 720-tall drawing buffer, about 0.43 on 2560×1440 and 0.39 on 2880×1800,
 *  0.35 from 3840×2160 on, whose default is already 0.5. */
const autoFloor = (fallback: number) => Math.min(ENGINE_LEAST, fallback * Math.SQRT1_2)

/** The bounds of `option` on a display of `displayPixels`: the default fraction of the display
 *  when absent (`displayResolutionFraction`) — a number that is none, NaN, alike —, guarded from
 *  that fraction down to the controller's floor where the controller `governs` and the fraction is
 *  below the display's own size, fixed at it else; the controller's between its floor
 *  (`autoFloor`) and that default for `'auto'`, that default also capping its choice when the page
 *  names no maximum, the floor its least when the page names no minimum, never above the maximum;
 *  one fixed scale for a number. */
export function renderScaleBounds(
  option: RenderScale | undefined,
  displayPixels: number,
  governs = true,
): RenderScaleBounds {
  const fallback = clampScale(displayResolutionFraction(displayPixels), 1, ENGINE_LEAST)
  const floor = autoFloor(fallback)
  if (option && typeof option === 'object') {
    const max = clampScale(option.max, fallback)
    return { auto: true, min: Math.min(max, clampScale(option.min, floor)), max }
  }
  if (option === 'auto') return { auto: true, min: floor, max: fallback }
  const asked = typeof option === 'number' && !Number.isNaN(option)
  if (!asked && governs && fallback < 1)
    return { auto: true, min: floor, max: fallback, guarded: true }
  const fixed = clampScale(asked ? option : undefined, fallback)
  return { auto: false, min: fixed, max: fixed }
}

/** Whether `option` asks render scale 1 whatever the display (`renderScaleBounds`): a number from 1 up, or bounds whose
 *  least and most are both named from 1 up — above 1 kept at 1. Bounds that leave either unnamed take the display's
 *  default or the controller's floor, at 1 on some displays only; none (`undefined`, or the `null` a page may write) is
 *  the engine's own scale, as in `renderScaleBounds`. */
export const asksScaleOne = (option: RenderScale | null | undefined) =>
  typeof option === 'number'
    ? option >= 1
    : !!option && typeof option === 'object' && (option.min ?? 0) >= 1 && (option.max ?? 0) >= 1

/** The multiple the render targets' sides are made at, the one a feature that reads whole tiles of
 *  its image assumes. */
const TARGET_ALIGNMENT = 8

/** The rounding error a product of a scale and an axis may carry, which `Math.ceil` must not
 *  count as a pixel (0.7 × 2080 is 1456 whole). */
const PRODUCT_EPSILON = 1e-9

/** One display axis drawn at `scale`, the view's own: exactly that fraction of it rounded up, so a
 *  view is never empty, and the axis itself at 1. It is not aligned: only the targets are
 *  (`renderAllocation`), the passes work on the view. */
export const renderExtent = (display: number, scale: number) =>
  scale >= 1 ? display : clamp(Math.ceil(scale * display - PRODUCT_EPSILON), 1, display)

/** One display axis of the render targets that draw `renderExtent` in their corner: that extent
 *  rounded up to a multiple of eight, at most the display's own. */
export const renderAllocation = (display: number, scale: number) =>
  Math.min(display, alignUp(renderExtent(display, scale), TARGET_ALIGNMENT))
