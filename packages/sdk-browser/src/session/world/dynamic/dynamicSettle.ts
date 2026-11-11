/**
 * A GEOMETRY ITS REWRITES TURNED DYNAMIC GOES BACK TO THE STATIC PATH ONCE QUIET, in the `pageWork`
 * family (`../../../geometry/work/workCode.ts`), whose tasks cut it: the world's own code holds
 * nothing of it but the turn (`dynamic.ts`, `wants`), which reaches it once the family landed. A
 * geometry rewritten on two frames in a row is drawn from one level of pages whose float vertices
 * are written in place — no coarser level, no tree for the rays, so neither a distance field nor
 * traced triangles —, apart from the run-time assemblies, and read by the temporal antialiasing as a
 * surface that moves by itself (`FLAG_DYNAMIC`). Once unchanged for a window (`QUIET_MS`,
 * `../quietWindow.ts`, the world's quiet window: seen at one step of its timer, the same at the next
 * one a window later), every rewrite of it read and uploaded and every resource of it landed
 * (`waitOf`), it leaves that path (`step`): its holders are told it changed, its version the same
 * (`Geometry._listeners`), and the meshes drawing it are read again and cut static once, then with
 * their coarser levels (`../cuts.ts`, `refine`), each drawing its dynamic resource until the static
 * one draws with every page resident (`../contents.ts`, `handOver`) — the same triangles, no image
 * without them —; one no mesh draws any more simply leaves it. Its next rewrite turns it dynamic
 * again at once, said again: its stroke goes on. As the reference draws an edited landscape its
 * static way again once its edits stopped for a lag (`ALandscapeProxy::UpdateNaniteRepresentation`,
 * `landscape.Nanite.LiveRebuildOnModification`) and caches a primitive as static again once it
 * stopped invalidating (`r.Shadow.Virtual.Cache.FramesStaticThreshold`). A geometry declared dynamic
 * (`usage: 'dynamic'`) is never turned, and stays so — one declared while turned too (`step`). The
 * turn is this world's: `usage` keeps what the page declared.
 *
 * The rest is the quiet window's timer's alone: no frame and no rewrite pays a thing for it. It reads
 * the geometry's resources where the world keeps them (`DynamicState.ways`), and asks no frame: its
 * rest reads the meshes again, which asks one, and a world on a fixed time step that draws none
 * keeps its clock, and the geometry, still. It stops with its world (`DynamicState.stop`).
 */
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Cut } from '../cuts.ts'
import type { DynamicState } from './dynamic.ts'
import { QUIET_MS, later, quietNow, type QuietTimer } from '../quietWindow.ts'

/** A geometry the world turned dynamic: its version when a step last saw it change, at `at` on the
 *  clock its frames live. */
type Turned = { version: number; at: number }

/** What the rest holds of a world: what it reads of it (`parts`, its dynamic geometry), the
 *  geometries it turned, and the timer that steps them on its frames' clock (`later`). */
type Rest = QuietTimer & { parts: DynamicState; turned: Map<Geometry, Turned> }

/** Each world's rest, made by its first geometry turned. */
const rests = new WeakMap<DynamicState, Rest>()

/** The resource each read of a world's resources gave (`DynamicState.ways`), once it landed, and
 *  the reads whose landing is watched. */
const landed = new WeakMap<Promise<Cut | null>, Cut | null>(),
  watched = new WeakSet<Promise<Cut | null>>()

/** `geometry`, turned dynamic by its rewrites, rests once quiet; nothing once its world is gone —
 *  the family reached after it. */
export function settle(world: DynamicState, geometry: Geometry) {
  if (world.disposed) return
  let rest = rests.get(world)
  if (!rest) {
    const made: Rest = {
      ...{ parts: world, turned: new Map(), timer: undefined, timerAt: 0 },
      wake: () => step(made, quietNow(made)),
    }
    rests.set(world, (rest = made))
    // The world gone, its rest stops: nothing of it is stepped again.
    world.stop = () => clearTimeout(made.timer)
  }
  rest.turned.set(geometry, { version: geometry.version, at: quietNow(rest) })
  later(rest)
}

/**
 * The quiet window's timer fired at `t`: each geometry turned dynamic unchanged since a step a window
 * ago, waiting on nothing (`waitOf`), rests: it leaves the dynamic path — its next change turning it
 * dynamic at once — and the meshes drawing it are read again. One rewritten since starts its window
 * again; the timer waits again for each one that does not rest. One the page declared dynamic since
 * is dynamic as declared: it leaves the rest, and stays.
 */
function step(rest: Rest, t: number) {
  const { parts: world, turned } = rest
  for (const [geometry, held] of turned) {
    if (geometry.usage === 'dynamic') {
      turned.delete(geometry)
      continue
    }
    if (geometry.version !== held.version) {
      held.version = geometry.version
      held.at = t
    }
    const quiet = t - held.at,
      wait = quiet < QUIET_MS ? QUIET_MS - quiet : waitOf(rest, geometry)
    if (wait >= 0) later(rest, wait)
    else {
      turned.delete(geometry)
      world.dynamic.delete(geometry)
      // Changed on the frame before whatever the frame: its next rewrite turns it at once.
      world.changes.set(geometry, {
        version: geometry.version,
        get frame() {
          return world.frame - 1
        },
        stroke: false,
      })
      // Its meshes read again as a page's write asks, the same version: cut static.
      geometry._listeners.emit()
    }
  }
}

/** How long `geometry`, a geometry `rest` turned, waits before it may rest, -1 for none: every
 *  resource of it the world reads landed, holding each rewrite of it read and uploaded. One not
 *  landed yet waits a window, its landing watched: it steps the geometries again at once. */
function waitOf(rest: Rest, geometry: Geometry) {
  const { parts: world } = rest
  for (const read of world.ways.get(geometry)?.values() ?? []) {
    if (!landed.has(read)) {
      if (!watched.has(read)) {
        watched.add(read)
        void read.then((cut) => {
          landed.set(read, cut)
          if (!world.disposed) later(rest, 0)
        })
      }
      return QUIET_MS
    }
    const cut = landed.get(read)
    if (cut && (world.dirty.has(cut) || cut.dynamic!.version !== geometry.version)) return QUIET_MS
  }
  return -1
}
