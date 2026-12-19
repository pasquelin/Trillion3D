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
  const far = near >= reach * reach ? 3 : 0
  if (axisLength < NEARLY_NO_AXIS) return far
  const distance = Math.sqrt(centre),
    radius = Math.sqrt(diagonal) / 2
  if (distance <= radius) return far
  const off = Math.acos(Math.max(-1, Math.min(1, along / (distance * Math.sqrt(axisLength)))))
  const angle = off - Math.asin(radius / distance)
  return far + (angle <= cone ? 0 : angle <= SIDE_ANGLE ? 1 : 2)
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
