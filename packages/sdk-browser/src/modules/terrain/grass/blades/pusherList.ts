import {
  NEAR_BODY_FLOATS,
  writeNearCharacter,
  type NearCharacter,
} from '../../../../physics/bodies/engine.ts'
import { MAX_PUSHER_RADIUS, type MeadowPushers } from './pushersApi.ts'
import { MAX_PUSHERS, PUSH_FIELD_SIDE, PUSH_FIELD_TEXEL } from './pushWgsl.ts'

/** @internal Metres about the eye a pusher is looked for within: the field's corner. */
export const PUSHER_REACH = ((PUSH_FIELD_SIDE * PUSH_FIELD_TEXEL) / 2) * Math.SQRT2

/** A view's pushers of a frame (`gatherPushers`): `NEAR_BODY_FLOATS` numbers each
 *  (`x, y, z, radius, vx, vz`), `MAX_PUSHERS` at most. Made once a view. */
export type PusherList = { readonly floats: Float32Array }

export const createPusherList = (): PusherList => ({
  floats: new Float32Array(MAX_PUSHERS * NEAR_BODY_FLOATS),
})

/** Where a frame's pushers come from: the meadows' page pushers (`createMeadowPushers`), the
 *  physics' moving bodies and possessed character (`PhysicsSession.bodiesNear`, none without
 *  physics), the character `world.controls` hold in hand where no physics runs — a body that
 *  stands where it was put (`createRestingBody`), its controller's feet, velocity and capsule —,
 *  the ground's height under a point (none: every pusher is taken as on the ground), the highest
 *  height it answers anywhere (`Infinity` where none is known) and the tallest blade, in metres,
 *  which a sphere above the ground must reach down to. */
export type PusherSources = {
  readonly pages: readonly MeadowPushers[]
  readonly bodiesNear:
    ((eye: ArrayLike<number>, r: number, out: Float32Array, at: number) => number) | null
  readonly character: NearCharacter | null
  readonly groundAt: ((x: number, z: number) => number) | null
  readonly groundTop: number
  readonly reachUp: number
}

/**
 * The radius over which a sphere of `radius` whose centre stands `gap` metres above the ground
 * meets blades up to `reachUp` metres tall: its widest section within the blades' layer, `radius`
 * where its centre lies within it, 0 where it passes above or below.
 *  @internal */
export function footprintRadius(radius: number, gap: number, reachUp: number) {
  const d = Math.max(0, gap - reachUp, -gap)
  return d >= radius ? 0 : Math.sqrt(radius * radius - d * d)
}

/** The world's clock over an image: `seconds` it moved on by, 0 paused. Read where it is used — a
 *  number handed to a call is boxed by it, at each image. */
export interface PushClock {
  readonly seconds: number
}

/**
 * The pushers of frame `frame` — the world's image number (`rt.timing.mainImage`), one for every
 * view of an image, which reads the page's nodes at the one velocity, and one more each image, paused
 * too; never the session's count — about the eye `eye` (in the world: x at 0, z at 2), `clock` the
 * world's seconds over that image (the same for every view, 0 paused), into `list` (`MAX_PUSHERS` at most): the page's first, then the character, then the
 * physics' bodies; each radius the part of its whole sphere that meets the blades
 * (`footprintRadius`), then held to `MAX_PUSHER_RADIUS` — the widest a page may name, a body's held
 * to it too —, a pusher that meets none left out, taking no place. Their count. Allocates nothing.
 */
export function gatherPushers(
  list: PusherList,
  eye: ArrayLike<number>,
  frame: number,
  clock: PushClock,
  sources: PusherSources,
) {
  return collect(list.floats, eye, frame, clock, sources)
}

/** Rows the sources may write a frame before the work list stops growing (`work`): past them, the
 *  first written are kept. */
const MOST_WRITTEN = MAX_PUSHERS * 64

/**
 * Every row a frame's sources write, before the rows that meet no blade are left out: a pusher
 * high over the meadow takes no place of the `MAX_PUSHERS` a list holds — 64 birds over the
 * grass leave the character's. Twice as large where the sources filled it, up to `MOST_WRITTEN`
 * rows, and written again: the frames after allocate nothing. One for every view, read within
 * the call.
 */
let work = new Float32Array(MAX_PUSHERS * 2 * NEAR_BODY_FLOATS)

/** The sources' rows written into `work` from its start (`gatherPushers`); with no clock, the
 *  page pushers looked at, not read (`MeadowPushers.look`). Their count. */
function written(
  eye: ArrayLike<number>,
  frame: number,
  clock: PushClock | null,
  sources: PusherSources,
) {
  const { pages, bodiesNear, character } = sources
  let n = 0
  for (let k = 0; k < pages.length; k++)
    n = clock
      ? pages[k].write(work, n, eye, PUSHER_REACH, frame, clock)
      : pages[k].look(work, n, eye, PUSHER_REACH)
  // The physics lists its own character; with none running, the one in hand stands on its own.
  if (bodiesNear) n = bodiesNear(eye, PUSHER_REACH, work, n)
  else if (character) n = writeNearCharacter(work, n, character)
  return n
}

/** `gatherPushers` into `floats`, as many as it holds, of the rows the sources wrote (`work`) that
 *  meet the blades. A page's pushers read again at the same frame read where its first read
 *  found them (`MeadowPushers.write`): written again into a larger list, nothing moves. */
function collect(
  floats: Float32Array,
  eye: ArrayLike<number>,
  frame: number,
  clock: PushClock | null,
  sources: PusherSources,
) {
  const { groundAt, groundTop, reachUp } = sources
  let n = written(eye, frame, clock, sources)
  while (n * NEAR_BODY_FLOATS >= work.length && work.length < MOST_WRITTEN * NEAR_BODY_FLOATS) {
    work = new Float32Array(work.length * 2)
    n = written(eye, frame, clock, sources)
  }
  const room = floats.length / NEAR_BODY_FLOATS
  let kept = 0
  for (let p = 0; p < n && kept < room; p++) {
    const o = p * NEAR_BODY_FLOATS
    const x = work[o],
      y = work[o + 1],
      z = work[o + 2]
    // Its bottom over the tips on the highest ground meets no blade (`footprintRadius` 0), the
    // ground under it not read: the same sums, a ground no higher, rounded no higher.
    if (groundAt && y - groundTop - reachUp >= work[o + 3]) continue
    // Held after the section: a ball 10 m round sitting on the ground meets the blades by less.
    const met = groundAt ? footprintRadius(work[o + 3], y - groundAt(x, z), reachUp) : work[o + 3]
    const radius = Math.min(met, MAX_PUSHER_RADIUS)
    if (!(radius > 0)) continue
    const w = kept * NEAR_BODY_FLOATS
    for (let k = 0; k < NEAR_BODY_FLOATS; k++) floats[w + k] = work[o + k]
    floats[w + 3] = radius
    kept++
  }
  return kept
}

/** Where `pushersMovedSince` looks: one for every view, read within the call. */
const looked = createPusherList()

/**
 * Whether the pushers about the eye `eye` are no more the first `count` of `seen`, the list a
 * view's last image gathered (`gatherPushers`) about that same eye: one came within reach or left
 * it, or moved — its place, its reach over the blades or its velocity —, looked at where each
 * stands now (`MeadowPushers.look`, `PusherSources.bodiesNear`), nothing of theirs kept. What a held
 * view reads to know that a pusher entered its grass since its image, where nothing else moves.
 * Allocates nothing.
 */
export function pushersMovedSince(
  seen: PusherList,
  count: number,
  eye: ArrayLike<number>,
  sources: PusherSources,
) {
  const now = looked.floats,
    before = seen.floats
  if (collect(now, eye, 0, null, sources) !== count) return true
  for (let k = 0; k < count * NEAR_BODY_FLOATS; k++) if (now[k] !== before[k]) return true
  return false
}
