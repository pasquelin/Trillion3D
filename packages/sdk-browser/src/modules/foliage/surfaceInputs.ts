import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { rotationMatrix4 } from '../../../../math/src/matrix/matrix4Compose.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { hypot4 } from '../../../../math/src/float/hypot.ts'
import type { OverlapBox, SurfaceQueryOptions } from './surfaceQueries.ts'
import type { OrientedBox } from './surfaceTree.ts'

/**
 * THE DOOR OF THE QUERIES A WORLD ANSWERS AT ONCE OF ITS MODELS' SURFACES (`world.raycastNow`,
 * `world.overlapNow`): each call's input checked once, before any surface is read or any model
 * walked, whether the surfaces' family has arrived or not — a question that cannot be asked is
 * refused by name, never answered `null`, never a raw `TypeError`. The ray's (`INVALID_RAYCAST`),
 * its reach as `world.raycast` refuses its own (`INVALID_RAYCAST_REACH`), the box's
 * (`INVALID_OVERLAP`), and the lists both read, by the call's code. A ray's direction and a box's
 * turn are made unit, as `world.raycast` makes its direction. Core code: the page holds it whether
 * it reads a surface or not.
 */

/** A ray as the surfaces are walked by: its origin, its unit direction, its reach, its options. */
export interface RayQuery {
  readonly origin: readonly number[]
  readonly direction: readonly number[]
  readonly reach: number
  readonly options: SurfaceQueryOptions
}

/** A box as the surfaces are walked by: its centre, unit axes, half extents and eight corners in
 *  the world, and its options. */
export interface BoxQuery {
  readonly box: OrientedBox & { readonly corners: readonly (readonly number[])[] }
  readonly options: SurfaceQueryOptions
}

/** Whether `v` holds three finite numbers `x`, `y` and `z`. */
function finiteXyz(v: unknown): v is { x: number; y: number; z: number } {
  const p = v as { x?: unknown; y?: unknown; z?: unknown } | null | undefined
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)
}

/** No options: every model, none passed by, any reach, no helper. */
const NO_OPTIONS: SurfaceQueryOptions = Object.freeze({})

/** `list`, the option `name` of a query, refused by `code` unless a list or unset. */
function checkedList(list: unknown, name: string, code: 'INVALID_RAYCAST' | 'INVALID_OVERLAP') {
  if (list !== undefined && !Array.isArray(list))
    throw new EngineError(code, `${name} is a list of objects`, { [name]: list })
}

/** `options`, none for unset, its lists arrays where given: refused by `code` otherwise. */
function checkedOptions(
  options: SurfaceQueryOptions | undefined,
  code: 'INVALID_RAYCAST' | 'INVALID_OVERLAP',
): SurfaceQueryOptions {
  const given = options ?? NO_OPTIONS
  checkedList(given.objects, 'objects', code)
  checkedList(given.skip, 'skip', code)
  return given
}

/** `reach` as `world.raycast` reads its own: a distance of 0 or more, `Infinity` taken; unset,
 *  any. */
function checkedReach(reach: unknown) {
  if (reach === undefined) return Infinity
  if (!(typeof reach === 'number' && reach >= 0))
    throw new EngineError('INVALID_RAYCAST_REACH', 'A raycast reach is 0 or more', { reach })
  return reach
}

/**
 * `ray` and `options` as a ray query walks them (`RayQuery`): the direction made unit, so that
 * every distance is in world units. Refused by name: an origin that is not finite, a direction of
 * no finite length above 0, `objects` or `skip` that is no list (`INVALID_RAYCAST`); a reach below
 * 0 or not a number (`INVALID_RAYCAST_REACH`).
 */
export function rayQuery(ray: Ray, options?: SurfaceQueryOptions): RayQuery {
  const given = checkedOptions(options, 'INVALID_RAYCAST')
  const { origin, direction: d } = (ray ?? {}) as Partial<Ray>
  const length = finiteXyz(d) ? length3(d.x, d.y, d.z) : NaN
  if (!finiteXyz(origin) || !finiteXyz(d) || !(length > 0 && Number.isFinite(length)))
    throw new EngineError(
      'INVALID_RAYCAST',
      'A ray has a finite origin and a direction of a finite length above 0',
      { origin, direction: d },
    )
  return {
    origin: [origin.x, origin.y, origin.z],
    direction: [d.x / length, d.y / length, d.z / length],
    reach: checkedReach(given.reach),
    options: given,
  }
}

/** A refusal of a box query's input, naming why (`INVALID_OVERLAP`). */
const refusedBox = (why: string, details: Record<string, unknown>) =>
  new EngineError('INVALID_OVERLAP', `A box has ${why}`, details)

/** `rotation` as a unit quaternion — none, no turn —: refused unless its four parts are finite and
 *  of a length above 0, made unit otherwise. */
function unitTurn(rotation: OverlapBox['rotation']) {
  if (rotation === undefined) return [0, 0, 0, 1]
  const { x, y, z, w } = (rotation ?? {}) as Partial<NonNullable<OverlapBox['rotation']>>
  const finite =
    Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && Number.isFinite(w)
  const length = finite ? hypot4(x!, y!, z!, w!) : NaN
  if (!(length > 0 && Number.isFinite(length)))
    throw refusedBox('a turn of four finite parts, of a length above 0', { rotation })
  return [x! / length, y! / length, z! / length, w! / length]
}

/**
 * `box` and `options` as a box query walks them (`BoxQuery`): the box as its centre, its unit axes
 * — the columns of its turn, made unit —, its half extents and its eight corners in the world.
 * Refused by name (`INVALID_OVERLAP`): a centre that is not finite, half extents that are no finite
 * numbers of 0 or more, a turn that is not finite or of no length, `objects` or `skip` that is no
 * list.
 */
export function boxQuery(box: OverlapBox, options?: SurfaceQueryOptions): BoxQuery {
  const given = checkedOptions(options, 'INVALID_OVERLAP')
  const { center: c, halfExtents: h, rotation } = (box ?? {}) as Partial<OverlapBox>
  if (!finiteXyz(c)) throw refusedBox('a finite centre', { center: c })
  if (!finiteXyz(h) || !(h.x >= 0 && h.y >= 0 && h.z >= 0))
    throw refusedBox('finite half extents of 0 or more', { halfExtents: h })
  const turn = rotationMatrix4(new Float64Array(16), unitTurn(rotation))
  const axes = [turn[0], turn[1], turn[2], turn[4], turn[5], turn[6], turn[8], turn[9], turn[10]]
  const centre = [c.x, c.y, c.z],
    half = [h.x, h.y, h.z]
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) =>
    [0, 1, 2].map(
      (a) =>
        centre[a] +
        (k & 1 ? 1 : -1) * half[0] * axes[a] +
        (k & 2 ? 1 : -1) * half[1] * axes[3 + a] +
        (k & 4 ? 1 : -1) * half[2] * axes[6 + a],
    ),
  )
  return { box: { centre, axes, half, corners }, options: given }
}
