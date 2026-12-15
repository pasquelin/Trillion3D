import { isFiniteNumber } from '../../../math/src/scalar/reals.ts'
import { refusal, type Refuse } from './nameMatch.ts'
import { dotVector3, writeNormalizedVector3 } from '../../../math/src/vector/vector.ts'
import { readVec3, type Vec3Like } from '../../../math/src/vector/vec3Input.ts'

/**
 * WHAT A VIEW CARRIES BESIDE ITS EYE (`Camera`, `../world/camera/camera.ts`): a plane that clips
 * what it draws, and the lists that say which objects it draws. Both belong to the view, never to
 * the world: a mirror, a portal or a minimap sees the same scene as the main image and differs by
 * them alone.
 *
 * THE CLIP PLANE is off by default: a view has none. Given a point of it, `base` (the origin), and
 * its `normal` (up, +y: the engine's up), the plane lets through what lies on the side the normal
 * points to; the normal is made a unit vector, and a zero normal names no plane. The cut culls,
 * in every world, what lies wholly behind it or rests on it, within a millimetre: the slab under a
 * planar mirror whose top is its plane is left out of the mirrored view. Where the world was made
 * with the project switch `cutClipPlane` on (`./cutOptions.ts`), decided when the world opens (a
 * write after it is refused by name), off by default, every pass that draws the scene's geometry
 * also cuts what straddles it, and the fog starts at it; without it, what straddles the plane is
 * drawn whole, its part behind the plane included — but in a planar mirror's view, whose surfaces,
 * opaque or translucent, and particles are cut at the plane and whose fog starts at it in every
 * world. A view with a plane is jittered like every other
 * projective view: the cut is tested in the world, not in the pixel the jitter moves. Shadows are not clipped: the light's views
 * carry none.
 *
 * THE LISTS are empty by default: nothing is filtered. `hidden` names objects the view does not
 * draw; `showOnly`, when it is a list — a view with none is `null` —, names the only objects it
 * draws, an empty list drawing nothing at all. An entry stands for the object and everything under
 * it; `hidden` wins over `showOnly`
 * for an object named by both. They apply while the run-time setting `cutViewFiltering` is on.
 *
 * THE OWNER is `null` by default: the view belongs to no one. A camera that names an owner — a node
 * of the scene, the player's — makes its view the owner's: an object that is the owner or under it
 * is owned by the view, and hides from it when it sets `ownerNoSee`, while an object that sets
 * `onlyOwnerSee` is drawn for the views that own it alone (`Object3D.ownerNoSee`, `onlyOwnerSee`).
 * It adds to the lists, `hidden` and `showOnly`, and the shadows the lights cast follow the main
 * view's.
 */

/** A point or a direction, as a page writes it: `[x, y, z]` or anything with those three fields. */
export type ClipPlaneVector = Vec3Like

/** A plane that clips a view: what a page writes (`Camera.clipPlane`). */
export interface ClipPlane {
  /** Any point of the plane. @defaultValue [0, 0, 0] */
  base?: ClipPlaneVector
  /** The direction the drawn side lies in; made a unit vector, a zero one naming no plane.
   *  @defaultValue [0, 1, 0] */
  normal?: ClipPlaneVector
}

/** A plane as the engine holds it, `[nx, ny, nz, w]` with `(nx, ny, nz)` a unit vector or zero: a
 *  point `p` is drawn when `n · p - w >= 0`. All four zero is no plane. */
export type ClipPlaneValues = readonly [number, number, number, number]

/** No plane: the value of a view that clips nothing. */
export const NO_CLIP_PLANE: ClipPlaneValues = Object.freeze([0, 0, 0, 0]) as ClipPlaneValues
/** The plane's point when the page names none. */
const DEFAULT_CLIP_PLANE_BASE: readonly [number, number, number] = [0, 0, 0]
/** The plane's normal when the page names none. */
const DEFAULT_CLIP_PLANE_NORMAL: readonly [number, number, number] = [0, 1, 0]

/** Three finite numbers of `value`, or the refusal `refuse` says. */
function triple(value: ClipPlaneVector, what: string, refuse: Refuse): [number, number, number] {
  const read = readVec3(value)
  if (!read.every(isFiniteNumber))
    return refuse(`${what} must be three finite numbers, got ${JSON.stringify(value)}`)
  return read
}

/**
 * The plane a page names, as the engine holds it: `null`, `undefined` or `false` none; an object
 * `{ base, normal }`, each left out at its default, the plane through `base` with the unit
 * `normal`. One reading of the option, whoever takes it.
 * @throws TypeError naming what it takes when the option is none of them.
 */
export function resolveClipPlane(option?: ClipPlane | false | null): ClipPlaneValues {
  if (option === undefined || option === null || option === false) return NO_CLIP_PLANE
  const refuse = refusal('clipPlane')
  if (typeof option !== 'object')
    return refuse(`must be false, null or { base, normal }, got ${String(option)}`)
  const base = triple(option.base ?? DEFAULT_CLIP_PLANE_BASE, 'base', refuse),
    normal = triple(option.normal ?? DEFAULT_CLIP_PLANE_NORMAL, 'normal', refuse)
  const unit: [number, number, number] = [0, 0, 0]
  writeNormalizedVector3(unit, 0, normal[0], normal[1], normal[2])
  // A zero normal stays zero through the normalisation: it names no plane.
  if (unit[0] === 0 && unit[1] === 0 && unit[2] === 0) return NO_CLIP_PLANE
  return [unit[0], unit[1], unit[2], dotVector3(unit, base)]
}

/** Whether `values` names a plane: a normal that is not zero. */
export const hasClipPlane = (values: ClipPlaneValues) =>
  values[0] !== 0 || values[1] !== 0 || values[2] !== 0

/**
 * The objects of a list a page writes, as a frozen copy: what the list held when it was written
 * is what the view draws by, a later change of the page's own array reaching none.
 * @throws TypeError naming the list when it is not a collection of objects.
 */
export function resolveViewList<T extends object>(option: Iterable<T>, name: string) {
  const refuse = refusal(name)
  if (typeof option !== 'object' || option === null || !(Symbol.iterator in option))
    return refuse('must be a list of objects')
  const list = [...option]
  if (list.some((entry) => typeof entry !== 'object' || entry === null))
    return refuse('must hold objects only')
  return Object.freeze(list) as readonly T[]
}

/**
 * The owner a page names, the node its view belongs to, or `null` for none.
 * @throws TypeError naming what it takes when the option is neither.
 */
export function resolveViewOwner<T extends object>(option: T | null): T | null {
  if (option === null) return null
  if (typeof option !== 'object' || (option as { isObject3D?: boolean }).isObject3D !== true)
    return refusal('owner')('must be a node of the scene or null')
  return option
}
