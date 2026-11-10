/**
 * A GEOMETRY ITS REWRITES TURNED DYNAMIC GOES BACK TO THE STATIC PATH ONCE QUIET. The world turns a
 * geometry dynamic itself when it is rewritten on two frames in a row (`dynamic.ts`, `wants`): it is
 * then drawn from one level of pages whose float vertices are written in place — no coarser level, no
 * tree for the rays, so neither a distance field nor traced triangles —, apart from the run-time
 * assemblies, and read by the temporal antialiasing as a surface that moves by itself
 * (`FLAG_DYNAMIC`). Once every rewrite of it was read and uploaded (`SettleHooks.ready`), the last
 * `QUIET_MS` ago (`SettleHooks.uploaded`, `../quietWindow.ts`, the world's quiet window), and no
 * resource of it is being made, it leaves that path (`SettleHooks.settle`): the meshes drawing it
 * are read again and cut static once, then with their coarser levels (`../cuts.ts`, `refine`), each
 * drawing its dynamic resource until the static one draws with every page resident
 * (`../contents.ts`, `handOver`) — the same triangles, no image without them. Its next rewrite turns
 * it dynamic again at once (`resumes`): its stroke goes on. As the reference draws an edited
 * landscape its static way again once its edits stopped for a lag
 * (`ALandscapeProxy::UpdateNaniteRepresentation`, `landscape.Nanite.LiveRebuildOnModification`) and
 * caches a primitive as static again once it stopped invalidating
 * (`r.Shadow.Virtual.Cache.FramesStaticThreshold`). A geometry declared dynamic (`usage: 'dynamic'`)
 * is never turned, and stays so.
 *
 * The rest is the quiet window's timer's alone (`step`): no frame and no rewrite pays a thing for it
 * but the clock its uploads are stamped by, read once a frame that uploads.
 */
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Cut } from '../cuts.ts'
import { QUIET_MS, createQuietTimer, quietNow, type QuietTimer } from '../quietWindow.ts'

/** What the rest reads and does of the world's dynamic geometry (`dynamic.ts`). */
type SettleHooks = {
  /** Asks the world a frame. */
  wake?: () => void
  /** Whether `cut`, a resource of `geometry`, holds every rewrite of it read and uploaded. */
  ready: (geometry: Geometry, cut: Cut) => boolean
  /** When `cut`'s last rewrite went up, its making for none, on the world's quiet clock. */
  uploaded: (cut: Cut) => number
  /** `geometry` leaves the dynamic path, `cuts` the resources its meshes draw. */
  settle: (geometry: Geometry, cuts: Iterable<Cut>) => void
}

/** A geometry the world turned dynamic: its resources being made. */
type Turned = { making: number }

/** What the rest holds (`createDynamicSettle`). */
type SettleState = {
  clock: (() => number) | undefined
  hooks: SettleHooks
  turned: Map<Geometry, Turned>
  /** The geometries that went back to the static path: their next rewrite turns them at once. */
  settled: WeakSet<Geometry>
  /** The resource of each dynamic geometry by the way it is read (`dynamic.ts`, `ways`), while the
   *  world holds it — one a later resource replaced draws no mesh —, and each one's geometry and
   *  way, for its `forget`. */
  cutsOf: WeakMap<Geometry, Map<string, Cut>>
  readOf: WeakMap<Cut, { geometry: Geometry; way: string }>
  timer: QuietTimer
}

/** The geometries the world turned dynamic, read on `clock` (`quietNow`), resting through `hooks`. */
export function createDynamicSettle(clock: (() => number) | undefined, hooks: SettleHooks) {
  const now = () => quietNow(clock)
  const s: SettleState = {
    ...{ clock, hooks, turned: new Map(), settled: new WeakSet() },
    ...{ cutsOf: new WeakMap(), readOf: new WeakMap() },
    timer: createQuietTimer(now, () => step(s, now())),
  }
  const { turned, settled } = s
  return {
    /** `geometry` turned dynamic by its rewrites, not by its declaration: it rests once quiet. */
    turn(geometry: Geometry) {
      settled.delete(geometry)
      turned.set(geometry, { making: 0 })
      s.timer.later()
    },
    /** Whether `geometry` went back to the static path once: its next rewrite turns it at once. */
    resumes: (geometry: Geometry) => settled.has(geometry),
    /** A new resource of `geometry` is being made: its rest waits on it. */
    making(geometry: Geometry) {
      const held = turned.get(geometry)
      if (held) held.making++
    },
    /** The resource `making` began is `cut`, read `way`, in place of the one it replaces; none when
     *  it failed. */
    made(geometry: Geometry, way: string, cut: Cut | null) {
      const held = turned.get(geometry)
      if (held?.making) held.making--
      if (cut) hold(s, geometry, way, cut)
    },
    /** `cut` was let go: its geometry, turned dynamic, when no resource of it is held nor made any
     *  more — no mesh draws it, it leaves the dynamic path at once —, else none. */
    forget(cut: Cut) {
      const read = s.readOf.get(cut),
        cuts = read && s.cutsOf.get(read.geometry)
      if (!read || cuts?.get(read.way) !== cut) return undefined
      cuts.delete(read.way)
      const held = turned.get(read.geometry)
      if (!held || held.making || cuts.size) return undefined
      turned.delete(read.geometry)
      settled.add(read.geometry)
      return read.geometry
    },
    /** The world is gone: no frame is asked any more. */
    dispose: () => s.timer.clear(),
  }
}
export type DynamicSettle = ReturnType<typeof createDynamicSettle>

/** `cut` is `geometry`'s resource read `way`, in place of the one it held. */
function hold(s: SettleState, geometry: Geometry, way: string, cut: Cut) {
  let cuts = s.cutsOf.get(geometry)
  if (!cuts) s.cutsOf.set(geometry, (cuts = new Map()))
  cuts.set(way, cut)
  s.readOf.set(cut, { geometry, way })
}

/** No resource: an empty list. */
const NONE: ReadonlyMap<string, Cut> = new Map()

/**
 * The quiet window's timer fired at `t`: each geometry turned dynamic whose resources are all `ready`,
 * none being made, the last of their uploads a window ago, rests (`SettleHooks.settle`); the timer
 * waits again for each other one. A frame is asked for one that waits on an upload or a resource, or
 * on time a world on a fixed time step passes only as it draws: a frame then moves its clock
 * (`quietNow`).
 */
function step(s: SettleState, t: number) {
  let waking = false
  for (const [geometry, held] of s.turned) {
    const cuts = s.cutsOf.get(geometry) ?? NONE
    const quiet = held.making ? NaN : t - lastUpload(geometry, cuts, s.hooks)
    if (!(quiet >= 0)) {
      s.timer.later()
      waking = true
    } else if (quiet < QUIET_MS) {
      s.timer.later(QUIET_MS - quiet)
      waking ||= !!s.clock
    } else {
      s.turned.delete(geometry)
      s.settled.add(geometry)
      s.hooks.settle(geometry, cuts.values())
    }
  }
  if (waking) s.hooks.wake?.()
}

/** When the last rewrite of `cuts` went up (`SettleHooks.uploaded`), or NaN while one is not `ready`:
 *  read or uploaded yet. */
function lastUpload(geometry: Geometry, cuts: ReadonlyMap<string, Cut>, hooks: SettleHooks) {
  let last = -Infinity
  for (const cut of cuts.values()) {
    if (!hooks.ready(geometry, cut)) return NaN
    last = Math.max(last, hooks.uploaded(cut))
  }
  return last
}
