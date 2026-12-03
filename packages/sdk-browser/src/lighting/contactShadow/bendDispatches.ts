/**
 * THE DISPATCHES OF A SCREEN-SPACE SHADOW MARCHED FROM A LIGHT'S PLACE ON THE SCREEN (`../../modules/shadows/contactShadow/bendWgsl.ts`): the kernel marches a
 * wavefront of `BEND_WAVE` pixels along the line from each pixel toward the light, so its groups are laid in the four quadrants about
 * the light's pixel, each quadrant a rectangle of wavefronts with a corner on the light, cut in two on its longer side where it is not
 * square. At most eight dispatches (two for each quadrant), a few when the light is off the screen and up to six when it is on it.
 */

/** The pixels of a wavefront, the workgroup size of the kernel. */
export const BEND_WAVE = 64
/** The most dispatches of one light. */
export const BEND_MAX_DISPATCHES = 8
/** The most lights marched in an image, a layer each (`bendTarget.ts`, `contactShadowMaxLights`); the others cast their stochastic ray. */
export const BEND_MAX_LAYERS = 16

/** One dispatch: the groups along x (always the wave), y and z, and the wavefront offset the kernel starts at, in pixels. */
interface BendDispatch {
  readonly groups: [number, number, number]
  readonly offset: [number, number]
}

/** The dispatches of a light and the light's coordinate, the same for them all: its pixel in `x` and `y`, its depth in `z`, and in `w` 1
 *  when the light is in front of the eye (a point or spot) and −1 when behind (the sun is a direction, in front when it shines toward the eye);
 *  `clipW` the clip w its pixel was divided by, held off 0 as that division holds it: the weight of its end of every line (`bendReach`).
 *  The first `count` of `dispatches` stand: a list written over in place, `BEND_MAX_DISPATCHES` records made once. */
export interface BendDispatchList {
  readonly light: [number, number, number, number]
  clipW: number
  readonly dispatches: readonly BendDispatch[]
  count: number
}

/** A list of no dispatch, to be written (`bendDispatchList`). */
export const createBendDispatchList = (): BendDispatchList => ({
  light: [0, 0, 0, 0],
  clipW: 0,
  dispatches: Array.from({ length: BEND_MAX_DISPATCHES }, () => ({
    groups: [0, 0, 0] as [number, number, number],
    offset: [0, 0] as [number, number],
  })),
  count: 0,
})

/** `from`'s groups and offset written into `into`. */
function copyDispatch(into: BendDispatch, from: BendDispatch) {
  into.groups[0] = from.groups[0]
  into.groups[1] = from.groups[1]
  into.groups[2] = from.groups[2]
  into.offset[0] = from.offset[0]
  into.offset[1] = from.offset[1]
}

/** A quadrant's dispatch cut in two where the diagonal ray leaves it (`delta` groups from its corner), the cut half one group wider:
 *  `main` and `split` written over, `split` a copy of `main` first. */
function splitAtDiagonal(q: number, main: BendDispatch, split: BendDispatch, delta: number) {
  copyDispatch(split, main)
  if (q === 0) {
    split.groups[2] = Math.min(main.groups[2], delta)
    main.groups[2] -= split.groups[2]
    split.offset[1] = main.offset[1] + main.groups[2]
    split.offset[0]--
    split.groups[1]++
  } else if (q === 1) {
    split.groups[1] = Math.min(main.groups[1], delta)
    main.groups[1] -= split.groups[1]
    split.offset[0] = main.offset[0] + main.groups[1]
    split.groups[2]++
  } else if (q === 2) {
    split.groups[1] = Math.min(main.groups[1], delta)
    main.groups[1] -= split.groups[1]
    main.offset[0] += split.groups[1]
    split.groups[2]++
    split.offset[1]--
  } else {
    split.groups[2] = Math.min(main.groups[2], delta)
    main.groups[2] -= split.groups[2]
    main.offset[1] += split.groups[2]
    split.groups[1]++
  }
}

/** Groups from the corner of quadrant `q` to where the diagonal ray leaves the rectangle `b` (left, bottom, right, top about the light). */
function diagonalGroups(q: number, b: readonly number[], wave: number) {
  let delta = b[0] - b[1]
  if (q === 1) delta = b[2] + b[1]
  if (q === 2) delta = -b[0] - b[3]
  if (q === 3) delta = -b[2] + b[3]
  return Math.trunc((delta + wave - 1) / wave)
}

/** Whether a dispatch holds a wavefront. */
const holds = (d: BendDispatch) => d.groups[1] > 0 && d.groups[2] > 0

/** The dispatches of quadrant `q` of the rectangle `b` about the light, in waves, written after the first `list.count`: none where it holds no wavefront. */
function quadrantDispatches(list: BendDispatchList, q: number, b: readonly number[], wave: number) {
  // Quadrants 0 and 3 are one wave taller, 1 and 2 one wave wider, for the diagonal's reads.
  const vertical = q === 0 || q === 3
  const lo0 = Math.trunc(Math.max(0, q & 1 ? b[0] : -b[2]) / wave),
    lo1 = Math.trunc(Math.max(0, q & 2 ? b[1] : -b[3]) / wave)
  const reach0 = (q & 1 ? b[2] : -b[0]) + wave * (vertical ? 1 : 2) - 1,
    reach1 = (q & 2 ? b[3] : -b[1]) + wave * (vertical ? 2 : 1) - 1
  const hi0 = Math.trunc(Math.max(0, reach0) / wave),
    hi1 = Math.trunc(Math.max(0, reach1) / wave)
  if (hi0 - lo0 <= 0 || hi1 - lo1 <= 0) return
  const at = list.count
  const main = list.dispatches[at]!
  main.groups[0] = wave
  main.groups[1] = hi0 - lo0
  main.groups[2] = hi1 - lo1
  main.offset[0] = (q & 1 ? lo0 : -hi0) + (q === 2 || q === 3 ? 1 : 0)
  main.offset[1] = (q & 2 ? -hi1 : lo1) + (q === 1 || q === 3 ? 1 : 0)
  // The far corner of the quadrant relative to the light: where the diagonal ray leaves the rectangle.
  const delta = diagonalGroups(q, b, wave)
  const split = list.dispatches[at + 1]!
  if (delta > 0) splitAtDiagonal(q, main, split, delta)
  // The parts that hold a wavefront kept, in order.
  let count = at
  if (holds(main)) count++
  if (delta > 0 && holds(split)) copyDispatch(list.dispatches[count++]!, split)
  list.count = count
}

/** The rectangle about the light, written at each list (`bendDispatchList`): one list made once. */
const about = [0, 0, 0, 0]

/**
 * The dispatches that cover the pixels `min`..`max` (inclusive, the light's rectangle of the screen) of a `size` view for the light whose
 * clip position, taken without the divide by w, is `projection` — `(position, 1)` for a point light, `(direction toward it, 0)` for a
 * sun —, wavefronts of `wave` pixels, written into `into` (the caller's, kept from light to light: nothing made).
 */
export function bendDispatchList(
  projection: readonly [number, number, number, number],
  size: readonly [number, number],
  min: readonly [number, number],
  max: readonly [number, number],
  wave = BEND_WAVE,
  into: BendDispatchList = createBendDispatchList(),
): BendDispatchList {
  // The divide by w loses its precision for a light very far off the screen: w is held off 0 by a margin that scales with the wave.
  const limit = 0.000002 * wave
  let w = projection[3]
  if (w >= 0 && w < limit) w = limit
  else if (w < 0 && w > -limit) w = -limit
  // The kernel is given the light in single floats and finds its pixel from them: so is the rectangle's.
  const { light } = into
  light[0] = Math.fround((projection[0] / w) * 0.5 * size[0] + 0.5 * size[0])
  light[1] = Math.fround((projection[1] / w) * -0.5 * size[1] + 0.5 * size[1])
  light[2] = Math.fround(projection[3] === 0 ? 0 : projection[2] / projection[3])
  light[3] = projection[3] > 0 ? 1 : -1
  const atX = Math.trunc(light[0] + 0.5),
    atY = Math.trunc(light[1] + 0.5)
  // The rectangle relative to the light, y up: left, bottom, right, top.
  about[0] = min[0] - atX
  about[1] = -(max[1] - atY)
  about[2] = max[0] - atX
  about[3] = -(min[1] - atY)
  into.count = 0
  for (let q = 0; q < 4; q++) quadrantDispatches(into, q, about, wave)
  for (let k = 0; k < into.count; k++) {
    const { offset } = into.dispatches[k]!
    offset[0] *= wave
    offset[1] *= wave
  }
  into.clipW = Math.fround(w)
  return into
}
