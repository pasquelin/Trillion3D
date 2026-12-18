import type { ColorInput } from '../../../../sdk-core/src/world/math/color.ts'
import type { GuideHandle } from './guideSet.ts'
import { hexOf } from './guideShape.ts'

/**
 * How a ground grid looks (`Guides.grid`): one surface over the plane `y = 0` of its pose, its
 * lines computed pixel by pixel. Its finest lines are `step` apart; each size above holds every
 * tenth line of the one below, up to `levels` sizes, and takes over from it as its lines close up
 * on the screen. A size shows whole while its lines stand `fadeWhole` CSS pixels apart or more,
 * and is gone at `fadeGone`: each way of lines (across x, across z) fades by the space of its own
 * lines, never as if they stood more than `fadeWays` times farther apart than those of the other
 * way. A line of a size is a major line while the size under it shows, a line once it has gone,
 * its width and colour passing from one to the other as that size fades. The axes x and z are
 * drawn in their colours, faded by nothing but the horizon. The whole grid fades towards the
 * horizon, evenly on the screen, from `hazeWhole` heights of the eye above the plane to
 * `hazeGone` (the height counted no less than `hazeLeast`).
 */
export interface GuideGridLook {
  /** The space between two of the finest lines, in metres of the plane. @defaultValue 1 */
  step: number
  /** The sizes of cells, each ten times the one before, from 1 to 8. @defaultValue 5 */
  levels: number
  /** A line, read as its sRGB hexadecimal number. Its default is 0x45484e. @defaultValue 4540494 */
  color: number
  /** A major line: a line while the size under it shows. Its default is 0x2c2e33. @defaultValue 2895411 */
  majorColor: number
  /** The x axis, the line `z = 0`. Its default is 0xe03131. @defaultValue 14692657 */
  axisXColor: number
  /** The z axis, the line `x = 0`. Its default is 0x1971c2. @defaultValue 1667522 */
  axisZColor: number
  /** The width of a line on the screen, in pixels of the screen (image pixels), whatever its
   *  density; under a pixel, it is drawn one pixel wide and as much paler. @defaultValue 1 */
  width: number
  /** The width of a major line, in pixels of the screen. @defaultValue 2 */
  majorWidth: number
  /** The width of an axis, in pixels of the screen. @defaultValue 3 */
  axisWidth: number
  /** The space between the lines of a size, in CSS pixels, from which it shows whole.
   *  @defaultValue 4 */
  fadeWhole: number
  /** The space between the lines of a size, in CSS pixels, at which it has faded out; read no
   *  greater than `fadeWhole`. @defaultValue 2 */
  fadeGone: number
  /** The most times farther apart than those of the other way a way of lines fades as, from 1
   *  (both ways fade together) up. @defaultValue 1.1 */
  fadeWays: number
  /** The distance ahead of the eye, in heights of the eye above the plane, from which the grid
   *  fades towards the horizon. @defaultValue 20 */
  hazeWhole: number
  /** The distance ahead, in heights of the eye, at which the grid has faded out; read no nearer
   *  than `hazeWhole`. @defaultValue 1000 */
  hazeGone: number
  /** The least height of the eye the haze counts, in metres. @defaultValue 5 */
  hazeLeast: number
}

/** The look of a grid as it is made: every member written by its own setter. */
export type GuideGridLookInput = Omit<
  Partial<GuideGridLook>,
  'color' | 'majorColor' | 'axisXColor' | 'axisZColor'
> & {
  /** A line's colour, any colour a colour takes. Its default is 0x45484e. @defaultValue 4540494 */
  color?: ColorInput
  /** A major line's colour: a line while the size under it shows. Its default is 0x2c2e33.
   *  @defaultValue 2895411 */
  majorColor?: ColorInput
  /** The x axis's colour, the line `z = 0`. Its default is 0xe03131. @defaultValue 14692657 */
  axisXColor?: ColorInput
  /** The z axis's colour, the line `x = 0`. Its default is 0x1971c2. @defaultValue 1667522 */
  axisZColor?: ColorInput
}

/** A grid's handle: each member of its look read and written in place, a write drawn at the next
 *  image; a value of the wrong kind or out of its bounds refused with a `TypeError`, nothing
 *  changed. */
export interface GuideGridHandle
  extends GuideHandle, Omit<GuideGridLook, 'color' | 'majorColor' | 'axisXColor' | 'axisZColor'> {
  setVisible(on: boolean): GuideGridHandle
  setTransform(matrix: ArrayLike<number> | { elements: ArrayLike<number> }): GuideGridHandle
  /** A line's colour, read as its sRGB hexadecimal number, written as any colour. */
  get color(): number
  set color(color: ColorInput)
  /** A major line's colour, read as its sRGB hexadecimal number, written as any colour. */
  get majorColor(): number
  set majorColor(color: ColorInput)
  /** The x axis's colour (`z = 0`), read as its sRGB hexadecimal number, written as any colour. */
  get axisXColor(): number
  set axisXColor(color: ColorInput)
  /** The z axis's colour (`x = 0`), read as its sRGB hexadecimal number, written as any colour. */
  get axisZColor(): number
  set axisZColor(color: ColorInput)
}

/** The look of a grid made with no option: the desktop editor's grid — its widths 1, 2 and 3
 *  pixels of the screen at every density, its sizes fading between 4 and 2 CSS pixels apart: small
 *  cells kept at middle distance and middle ones far away, never large empty ones. */
export const GUIDE_GRID_LOOK: Readonly<GuideGridLook> = Object.freeze({
  step: 1,
  levels: 5,
  color: 0x45484e,
  majorColor: 0x2c2e33,
  axisXColor: 0xe03131,
  axisZColor: 0x1971c2,
  width: 1,
  majorWidth: 2,
  axisWidth: 3,
  fadeWhole: 4,
  fadeGone: 2,
  fadeWays: 1.1,
  hazeWhole: 20,
  hazeGone: 1000,
  hazeLeast: 5,
})

/** The most sizes a grid holds: eight span ten million times its step, past any view. */
export const GUIDE_GRID_LEVELS = 8

type NumberField = Exclude<keyof GuideGridLook, ColorField>
type ColorField = 'color' | 'majorColor' | 'axisXColor' | 'axisZColor'
const COLOR_FIELDS: readonly ColorField[] = ['color', 'majorColor', 'axisXColor', 'axisZColor']

/** Each number's bounds, `[least, most]`, the least excluded where `open`: every one of them
 *  keeps the grid's uniform finite in 32-bit floats (its largest size ten million steps, one over
 *  its nearest haze no more than a million over the least eye height). */
const BOUNDS: Record<NumberField, readonly [least: number, most: number, open?: boolean]> = {
  step: [1e-6, 1e30],
  levels: [1, GUIDE_GRID_LEVELS],
  width: [0, 64, true],
  majorWidth: [0, 64, true],
  axisWidth: [0, 64, true],
  fadeWhole: [0, 4096, true],
  fadeGone: [0, 4096, true],
  fadeWays: [1, 64],
  hazeWhole: [1e-3, 1e6],
  hazeGone: [0, 1e6],
  hazeLeast: [1e-3, 1e6],
}
const NUMBER_FIELDS = Object.keys(BOUNDS) as NumberField[]

/** `value` checked for the number `field`: refused with a `TypeError` naming it, never clamped. */
function checkedNumber(field: NumberField, value: unknown) {
  const [least, most, open] = BOUNDS[field]
  const fits =
    typeof value === 'number' &&
    Number.isFinite(value) &&
    (open ? value > least : value >= least) &&
    value <= most &&
    (field !== 'levels' || Number.isInteger(value))
  if (!fits)
    throw new TypeError(
      `grid ${field}: ${String(value)} is not ${field === 'levels' ? 'a whole number' : 'a number'} from ${least}${open ? ' (excluded)' : ''} to ${most}`,
    )
  return value
}

/** `value` read as the colour `field`: refused with a `TypeError` naming it — none (`undefined`,
 *  `null`) nor anything that is no colour is taken for white. */
function checkedColor(field: ColorField, value: unknown) {
  if (value !== undefined && value !== null)
    try {
      return hexOf(value as ColorInput)
    } catch (error) {
      throw new TypeError(`grid ${field}: ${(error as Error).message}`, { cause: error })
    }
  throw new TypeError(`grid ${field}: ${String(value)} is no colour`)
}

/** The look `input` asks, every member it leaves its default, each checked. */
export function gridLook(input: GuideGridLookInput = {}): GuideGridLook {
  const look = { ...GUIDE_GRID_LOOK }
  for (const field of NUMBER_FIELDS)
    if (input[field] !== undefined) look[field] = checkedNumber(field, input[field])
  for (const field of COLOR_FIELDS)
    if (input[field] !== undefined) look[field] = checkedColor(field, input[field])
  return look
}

/**
 * `handle` made the handle of a grid of `look` (`GuideGridHandle`): each member read from `look`,
 * written into it checked, `changed` told of a write that moved it.
 */
export function gridHandle(
  handle: GuideHandle,
  look: GuideGridLook,
  changed: () => void,
): GuideGridHandle {
  const members: PropertyDescriptorMap = {}
  for (const field of NUMBER_FIELDS)
    members[field] = {
      enumerable: true,
      get: () => look[field],
      set(value: unknown) {
        const next = checkedNumber(field, value)
        if (next === look[field]) return
        look[field] = next
        changed()
      },
    }
  for (const field of COLOR_FIELDS)
    members[field] = {
      enumerable: true,
      get: () => look[field],
      set(value: ColorInput) {
        const next = checkedColor(field, value)
        if (next === look[field]) return
        look[field] = next
        changed()
      },
    }
  return Object.defineProperties(handle, members) as GuideGridHandle
}
