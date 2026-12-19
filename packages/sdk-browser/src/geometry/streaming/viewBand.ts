/**
 * THE VIEW BANDS: the one order everything the engine loads follows, from where it stands to the
 * view (`viewStep`), then by its own priority (`loadRank`).
 *
 * | Band | Where |
 * |---|---|
 * | 1 | Ahead: inside the view's cone, nearer than the reach |
 * | 2 | Beside: past the cone, nearer than the reach |
 * | 3 | Behind: past `SIDE_ANGLE`, nearer than the reach |
 * | 4 | Past the reach: ahead, then beside, then behind |
 *
 * A step (0..5) orders the six places: the three directions within the reach, then the same three
 * past it; a band is a step with the far directions merged (`bandOf`). The reach is the loading
 * radius of what is ranked — a partition grid's circle (`radiusIn`, `source.ts`) —, so band 1 holds
 * every cell the view's cone loads, and an image that waits for band 1 shows no hole where it looks.
 * A box is in the cone when its bounding sphere meets it; a box whose ground footprint holds the
 * eye — the ground under the camera — or that holds the eye is ahead and within the reach whatever
 * the view's axis and the eye's height: band 1 always.
 * A view with no axis has every box within reach ahead.
 *
 * Cost: O(1) per box, no allocation.
 */

/** The half angle of the view's cone, in radians: a wide view's half diagonal, wider than a
 *  usual camera's so that what the image shows is always inside. */
export const VIEW_CONE_HALF_ANGLE = Math.PI / 3
/** The angle off the view's axis past which a box is behind, in radians; beside up to it. */
export const SIDE_ANGLE = (2 * Math.PI) / 3
/** The steps: three directions within the reach, three past it. */
export const VIEW_STEPS = 6
/** The squared length under which the view's axis is taken as none. */
const NEARLY_NO_AXIS = 1e-12

/**
 * The step (0..5) of the box `bounds` at `at` (min x, y, z, max x, y, z) seen from `eye` along the
 * unit `axis`, with the reach `reach` (metres) and the cone's half angle `cone`: 0 ahead, 1 beside,
 * 2 behind, within the reach; 3, 4, 5 the same past it.
 */
export function viewStep(
  eye: ArrayLike<number>,
  axis: ArrayLike<number>,
  bounds: ArrayLike<number>,
  at: number,
  reach: number,
  cone = VIEW_CONE_HALF_ANGLE,
) {
  let near = 0,
    centre = 0,
    along = 0,
    diagonal = 0,
    axisLength = 0
  for (let k = 0; k < 3; k++) {
    const lo = bounds[at + k],
      hi = bounds[at + 3 + k],
      e = eye[k]
    const gap = e < lo ? lo - e : e > hi ? e - hi : 0
    near += gap * gap
    const to = (lo + hi) / 2 - e
    centre += to * to
    along += to * axis[k]
    diagonal += (hi - lo) * (hi - lo)
    axisLength += axis[k] * axis[k]
  }
  const footprint =
    eye[0] >= bounds[at] &&
    eye[0] <= bounds[at + 3] &&
    eye[2] >= bounds[at + 2] &&
    eye[2] <= bounds[at + 5]
  // The ground under the eye stands ahead and near however high the eye flies.
  if (footprint || near === 0) return 0
  const far = near >= reach * reach ? FAR_AHEAD : 0
  if (axisLength < NEARLY_NO_AXIS) return far
  const distance = Math.sqrt(centre),
    radius = Math.sqrt(diagonal) / 2
  if (distance <= radius) return far
  const off = Math.acos(Math.max(-1, Math.min(1, along / (distance * Math.sqrt(axisLength)))))
  const angle = off - Math.asin(radius / distance)
  return far + (angle <= cone ? 0 : angle <= SIDE_ANGLE ? 1 : 2)
}

/** The step of what stands ahead past the reach (`viewStep`). */
export const FAR_AHEAD = 3

/**
 * The share of a loading reach within which what stands ahead holds the session's first image in
 * its own detail (`veilReach`, `veilHolds`); past it, ahead, a stand-in shown is enough — an HLOD
 * actor, or a coarse version of a mesh cut at run time —, refined once its detail lands (decision
 * 7). A stand-in's error on screen falls as its distance grows: an HLOD actor, drawn for good past
 * the reach, errs at half of it twice what it errs there — a pixel more where its build errs a pixel
 * at the reach —, and only while the detail is on its way.
 */
export const VEIL_REACH_SHARE = 1 / 2

/** The veil's reach, metres, for what loads within `reach` (`VEIL_REACH_SHARE`). */
export const veilReach = (reach: number) => reach * VEIL_REACH_SHARE

/** The distance, metres, past which a stand-in whose geometric error is `error` metres strays from
 *  its detail by less than a pixel, `pixelsPerRadian` the view's pixels per radian: the veil's
 *  reach of a mesh whose stand-in says its error. */
export const standInReach = (error: number, pixelsPerRadian: number) => error * pixelsPerRadian

/** Whether what stands at `step` — taken with the veil's reach — holds the session's first image,
 *  `standIn` whether a simplified version of it is shown: ahead within the veil's reach always;
 *  ahead past it only with no stand-in shown, never a hole where the view looks; beside and behind
 *  never — the veil falls once band 1 is ready (decision 3). */
export const veilHolds = (step: number, standIn: boolean) =>
  step === 0 || (step === FAR_AHEAD && !standIn)

/** A view as the veil reads it: its eye, its unit axis, its cone's half angle, radians, and its
 *  pixels per radian — the image's height over twice the tangent of its half field. */
export type VeilView = {
  eye: ArrayLike<number>
  axis: ArrayLike<number>
  cone: number
  pixelsPerRadian: number
}

/** Whether the box `box` holds the session's first image seen from `view` (`veilHolds`), `standIn`
 *  the geometric error, metres, of the simplified version of what it bounds shown — none,
 *  undefined —: ahead and bare, or ahead nearer than its stand-in strays by a pixel
 *  (`standInReach`). */
export function veilHoldsBox(view: VeilView, box: ArrayLike<number>, standIn?: number) {
  const shown = standIn !== undefined
  const reach = shown ? standInReach(standIn, view.pixelsPerRadian) : Infinity
  return veilHolds(viewStep(view.eye, view.axis, box, 0, reach, view.cone), shown)
}

/** The band (1..4) of a step (`viewStep`). */
export const bandOf = (step: number) => Math.min(step, 3) + 1

/** The priority marks on the one scale, 0 (the highest) to 255 (the lowest), the partition
 *  sources' (`streamingSourceOptions.ts`): a word names its mark. */
export const LOAD_PRIORITY = {
  critical: 0,
  high: 64,
  normal: 128,
  low: 192,
  deferred: 255,
} as const
export type LoadPriority = keyof typeof LOAD_PRIORITY | number

/** The number a priority word or number stands for on the scale, clamped to 0..255. */
export const priorityValue = (priority: LoadPriority = 'normal') =>
  typeof priority === 'number'
    ? Math.max(0, Math.min(255, Math.round(priority)))
    : LOAD_PRIORITY[priority]

/**
 * The load rank of what stands at `step` (`viewStep`) with the priority `priority` (0..255): the
 * lower loads first. A critical one (0) ranks before every step, a deferred one (255) after every
 * step; any other ranks by its step, then by its priority. One key for cells, cuts, pages and
 * textures: a single order, never a second one beside it.
 */
export function loadRank(step: number, priority: number = LOAD_PRIORITY.normal) {
  const lane =
    priority <= LOAD_PRIORITY.critical ? -1 : priority >= LOAD_PRIORITY.deferred ? VIEW_STEPS : step
  return lane * 256 + priority
}

/** Whether what has the load rank `rank` (`loadRank`) holds the first image: band 1 or critical,
 *  never deferred. */
export const holdsFirstImage = (rank: number) => rank < 256
