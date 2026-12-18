import { Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { resolveCameraWorld } from '../../../../camera/world.ts'
import { followsLast } from '../../../../frame/loop/imageNumber.ts'
import { NEAR_BODY_FLOATS } from '../../../../physics/bodies/engine.ts'
import type { PushClock } from './pusherList.ts'
import { grassRefusal as refusal } from '../grassRefusal.ts'
import { PUSH_FIELD_SIDE, PUSH_FIELD_TEXEL } from './pushWgsl.ts'

/** The widest pusher a page names, in metres: a quarter of the field's side (8 m). */
export const MAX_PUSHER_RADIUS = (PUSH_FIELD_SIDE * PUSH_FIELD_TEXEL) / 4

/** What `meadow.addPusher` takes: `radius`, the world's metres, required — no default —, above 0
 *  and at most `MAX_PUSHER_RADIUS` (8 m), else refused by name (`INVALID_GRASS`). A sphere of that
 *  radius about the node's origin — its scale not read —, cut by the blades' layer, from the ground
 *  under it up to the tallest tips (`footprintRadius`): a node higher over the tips than its radius,
 *  or lower under the ground, treads none. Within the circle it meets them in, the blades rooted by
 *  the path the origin swept since the frame before are trodden, laid along its motion and away from
 *  that path, as freshly as `1 − (d / r)⁴` at the distance `d` from it (`pushDeposit`): fully on the
 *  path, not at all from the circle's rim on. */
export type PusherOptions = {
  /** The pusher's radius, in the world's metres, required: above 0 and at most
   *  `MAX_PUSHER_RADIUS` (8 m), else refused by name (`INVALID_GRASS`). */
  readonly radius: number
}

/** The fastest a page's node is taken to move, m/s: a jump past it between two frames read in a
 *  row — a node placed elsewhere, a teleport — is no motion, and pushes no band of blades along the
 *  way it never went. 100 m/s is past anything a page animates through grass (a car at 360 km/h);
 *  over a frame of 1/60 s it lets 1.7 m pass, over a hitch of half a second 50 m.
 *  @internal */
export const MAX_PUSHER_SPEED = 100

/** A node a page pushes the blades with: its radius, where it stood at the frame it was last read
 *  (`frame`, -Infinity never), and its velocity at that frame: every view of the frame reads both. */
type PageEntry = {
  readonly node: Object3D
  radius: number
  x: number
  y: number
  z: number
  vx: number
  vz: number
  frame: number
}

/** `options.radius`, refused by name unless a number above 0 and at most `MAX_PUSHER_RADIUS`. */
function checkedRadius(options: unknown) {
  const radius = (options as Partial<PusherOptions> | null | undefined)?.radius
  if (
    typeof radius !== 'number' ||
    !Number.isFinite(radius) ||
    radius <= 0 ||
    radius > MAX_PUSHER_RADIUS
  )
    throw refusal(`a pusher's \`radius\` is metres above 0, at most ${MAX_PUSHER_RADIUS}`, {
      radius,
    })
  return radius
}

/** The rank of `node`'s entry in `entries`, -1 for none. */
function indexOf(entries: PageEntry[], node: Object3D) {
  for (let k = 0; k < entries.length; k++) if (entries[k].node === node) return k
  return -1
}

/** Entry `k` of `entries` taken out, the last in its place. */
function drop(entries: PageEntry[], k: number) {
  const last = entries.pop()!
  if (k < entries.length) entries[k] = last
}

/** The destroyed nodes of `entries` let go. */
function prune(entries: PageEntry[]) {
  for (let k = entries.length - 1; k >= 0; k--) if (!entries[k].node._alive) drop(entries, k)
}

/** `node` added to `entries` with the radius `options` gives it, or its radius taken anew where it
 *  is there (`MeadowPushers.add`). */
function addPusher(entries: PageEntry[], node: Object3D, options: PusherOptions) {
  if (!(node instanceof Object3D) || !node._alive)
    throw refusal('a pusher is a node of the scene, not destroyed', { node })
  const radius = checkedRadius(options)
  // The destroyed ones let go here too: a page that adds and destroys while no frame writes
  // holds none of them.
  prune(entries)
  const k = indexOf(entries, node)
  if (k >= 0) entries[k].radius = radius
  else entries.push({ node, radius, x: 0, y: 0, z: 0, vx: 0, vz: 0, frame: -Infinity })
}

/** Where a pusher stands as `standing` reads it, `x, y, z`, in place: no number crosses a call. */
const stood = new Float64Array(3)

/** Into `stood`, where `entry`'s node stands at frame `frame`: where the frame's first read found
 *  it, read now at that read — kept, with the velocity since the frame before over `clock` —; with
 *  no clock, read now, nothing kept. */
function standing(entry: PageEntry, frame: number, clock: PushClock | null) {
  if (clock && entry.frame === frame) {
    stood[0] = entry.x
    stood[1] = entry.y
    stood[2] = entry.z
    return
  }
  // The frame's first read; the views after it read where that one found it.
  const w = resolveCameraWorld(entry.node).matrixWorld.elements
  const px = (stood[0] = w[12]),
    py = (stood[1] = w[13]),
    pz = (stood[2] = w[14])
  if (!clock) return
  // From where it stood at the frame before, read then; else, or past the fastest a node
  // moves, it starts still.
  const seconds = clock.seconds,
    moves = followsLast(entry.frame, frame) && seconds > 0
  let vx = moves ? (px - entry.x) / seconds : 0,
    vz = moves ? (pz - entry.z) / seconds : 0
  if (vx * vx + vz * vz > MAX_PUSHER_SPEED * MAX_PUSHER_SPEED) vx = vz = 0
  entry.vx = vx
  entry.vz = vz
  entry.x = px
  entry.y = py
  entry.z = pz
  entry.frame = frame
}

/** The pushers of `entries` written into `out` from pusher `at` (`MeadowPushers.write`) at frame
 *  `frame` over `clock`; with no clock, as `look` reads them: every node read where it stands
 *  now, nothing kept, none let go. The count written so far. */
function readPushers(
  entries: PageEntry[],
  out: Float32Array,
  at: number,
  eye: ArrayLike<number>,
  reach: number,
  frame: number,
  clock: PushClock | null,
) {
  const x = eye[0]!,
    z = eye[2]!
  for (let k = entries.length - 1; k >= 0; k--) {
    const entry = entries[k]
    if (!entry.node._alive) {
      if (clock) drop(entries, k)
      continue
    }
    standing(entry, frame, clock)
    // Written here, not through `writeNearRow`: a call handed these numbers boxes them.
    const px = stood[0]!,
      py = stood[1]!,
      pz = stood[2]!
    const o = at * NEAR_BODY_FLOATS,
      dx = px - x,
      dz = pz - z,
      within = reach + entry.radius
    if (o + NEAR_BODY_FLOATS > out.length || dx * dx + dz * dz > within * within) continue
    out[o] = px
    out[o + 1] = py
    out[o + 2] = pz
    out[o + 3] = entry.radius
    out[o + 4] = entry.vx
    out[o + 5] = entry.vz
    at++
  }
  return at
}

/**
 * THE PAGE'S PUSHERS OF A MEADOW, `meadow.addPusher(node, { radius })` and
 * `meadow.removePusher(node)`: nodes with no body — a page's animation, a thing the page moves —
 * that bend its blades as a body does, within `radius` of the node's origin along the ground
 * (`PusherOptions`), its velocity the way it went since the frame before over the world's seconds
 * (none paused, none at its first frame or after a frame that did not read it, none past
 * `MAX_PUSHER_SPEED`). A node added again takes its new radius; a node destroyed leaves at the next
 * frame, or at the next `add`. Refused by name (`INVALID_GRASS`): a node that is no node of the
 * scene or is destroyed, a radius that is not metres above 0, at most `MAX_PUSHER_RADIUS`.
 */
export function createMeadowPushers() {
  const entries: PageEntry[] = []
  return {
    /** How many nodes push now. */
    get count() {
      return entries.length
    },
    /** `node` pushes the blades within `options.radius` metres of its origin along the ground. */
    add(node: Object3D, options: PusherOptions) {
      addPusher(entries, node, options)
    },
    /** `node` pushes no more: whether it did. */
    remove(node: Object3D) {
      const k = indexOf(entries, node)
      if (k < 0) return false
      drop(entries, k)
      return true
    },
    /** Every node let go (the meadow ended). */
    clear() {
      entries.length = 0
    },
    /**
     * The pushers within `reach` metres of the eye `eye` (x at 0, z at 2) along the ground written into `out` from pusher
     * `at` (`NEAR_BODY_FLOATS` numbers each: `x, y, z, radius, vx, vz`) as room is left, at frame
     * `frame` — the world's image number (`rt.timing.mainImage`), one for every view of an image and
     * one more each image, paused too; never the session's count —, `clock` the world's seconds
     * over that image, the same for every view, 0 paused (`PushClock`); the count written so far. Every node is read — where it stands kept for its next velocity —, a destroyed
     * one let go. Each view of a frame writes the velocity its first read found: the frame's, not
     * zero for the second. Allocates nothing.
     */
    write(
      out: Float32Array,
      at: number,
      eye: ArrayLike<number>,
      reach: number,
      frame: number,
      clock: PushClock,
    ) {
      return readPushers(entries, out, at, eye, reach, frame, clock)
    },
    /** The pushers as `write` writes them, each where its node stands now, at the velocity its
     *  last read found, nothing kept nor let go: what a held view looks at to know whether a pusher
     *  came, went or moved since its image (`pushersMovedSince`). Allocates nothing. */
    look(out: Float32Array, at: number, eye: ArrayLike<number>, reach: number) {
      return readPushers(entries, out, at, eye, reach, -Infinity, null)
    },
  }
}

/** A meadow's page pushers (`createMeadowPushers`). */
export type MeadowPushers = ReturnType<typeof createMeadowPushers>
