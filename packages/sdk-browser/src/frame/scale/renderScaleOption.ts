import { alignUp } from '../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { displayResolutionFraction } from './displayResolutionFraction.ts'
/**
 * The render scale a page asks: the fraction of the display, per axis, the image is drawn at before
 * temporal antialiasing rebuilds it to the display. Absent or `'auto'`, the frame budget chooses
 * it between the controller's floor (`autoFloor`) and the default for the display's resolution
 * (`displayResolutionFraction`); `{ min, max }` bounds that choice (`max` that default, `min` that
 * floor when absent), a number fixes it — 1, the display's own size. A fixed scale and `max` are
 * kept within 0.5 and 1, `min` within the floor and 1.
 */
export type RenderScale = number | 'auto' | { min?: number; max?: number }

/** Smallest fixed render scale: half the display per axis, the controller's floor where the
 *  display's default is 1 (`autoFloor`). */
export const MIN_RENDER_SCALE = 0.5

/** What a page's `RenderScale` asks, in `[autoFloor, 1]`: the controller's bounds, or one
 *  scale (`min` = `max`) when it is fixed. */
export interface RenderScaleBounds {
  auto: boolean
  min: number
  max: number
}

/** A fraction in `[least, 1]`; `fallback` when absent or not a number. */
const clampScale = (value: number | undefined, fallback: number, least = MIN_RENDER_SCALE) =>
  value === undefined || Number.isNaN(value) ? fallback : clamp(value, least, 1)

/** The least the controller draws a moving camera at on a display whose default fraction is
 *  `fallback` (held within 0.5 and 1): half of it per axis, a quarter of its pixels — 0.5 on a
 *  720-tall drawing buffer, about 0.36 on 1920×1080, 0.30 on 2560×1440 and 0.28 on 2880×1800,
 *  0.25 from 3840×2160 on. The passes drawn at the display's size are as costly at any scale, so
 *  the floor is low enough for the rest of the frame to give way to them. A camera that stands is
 *  drawn at the default (`followStanding`). */
export const autoFloor = (fallback: number) => fallback / 2

/** Whether `option` leaves the scale to the controller within its own bounds: absent, `'auto'`, or
 *  a number that is none (NaN). */
export const asksTheController = (option: RenderScale | undefined) =>
  option === undefined || option === 'auto' || Number.isNaN(option)

/** The bounds of `option` on a display of `displayPixels`: the controller's between its floor
 *  (`autoFloor`) and the default fraction of the display (`displayResolutionFraction`) when absent
 *  or `'auto'` — a number that is none, NaN, alike —, that default also capping its choice when the
 *  page names no maximum, the floor its least when the page names no minimum; one fixed scale for a
 *  number. */
export function renderScaleBounds(
  option: RenderScale | undefined,
  displayPixels: number,
): RenderScaleBounds {
  const fallback = clampScale(displayResolutionFraction(displayPixels), 1)
  const floor = autoFloor(fallback)
  if (option && typeof option === 'object') {
    const max = clampScale(option.max, fallback)
    return { auto: true, min: Math.min(max, clampScale(option.min, floor, floor)), max }
  }
  if (asksTheController(option) || typeof option !== 'number')
    return { auto: true, min: floor, max: fallback }
  const fixed = clampScale(option, fallback)
  return { auto: false, min: fixed, max: fixed }
}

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
