import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import {
  drawnTriangles,
  type DrawnTriangles,
} from '../../../../sdk-core/src/world/geometry/drawn.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { hostGeometry } from './geometry.ts'
import { holdFlatFaces } from '../../placement/coplanar/flatFaces.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import {
  cutRuntimePrimitive,
  type RuntimePrimitive,
} from '../../geometry/runtime/runtimePrimitive.ts'
import { packDrawn, sharedTriangles } from '../../geometry/runtime/runtimePack.ts'
import type { CutOrder } from '../../geometry/work/host.ts'
import { LOAD_PRIORITY } from '../../../../sdk-core/src/contracts/loadPriority.ts'
import { loadPriorityOf } from '../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { meshWorldBox, type MeshStandIn } from './readingHolds.ts'
import {
  createReadTurns,
  readContent,
  readingOf,
  type Content,
  type Reading,
} from './cutContent.ts'
import { createWorldDynamic, type DynamicHeld } from './dynamic/dynamic.ts'
import { served } from '../../geometry/streaming/served.ts'
import { handOver } from '../../geometry/streaming/handOver.ts'
import { yieldToEventLoop } from '../../frame/scheduling.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { noticeRefused, type WorldNotices } from '../../diagnostic/world/worldNotices.ts'
import {
  noticeCutFailed,
  noticeMissingVertices,
  noticeDeformedTreeRefused,
  noticeUnknownJoints,
} from '../../diagnostic/world/worldNotices.ts'

/** Triangles past which a static surface wears a stand-in first: below, its own cut lands in about
 *  as little time. At 65 536, a mesh of 48 000 held a dense world's first image 3 s; at 8 192,
 *  one of 7 344 still held it 0.4 s (#1606). */
const STAND_IN_TRIANGLES = 4096

/**
 * A geometry resource: triangles cut into pages once, whatever number of geometry objects carry
 * the same content and whatever number of meshes place them. `users` are the meshes that draw it
 * now; `held` says a session still reads its pages. It is released when both are gone.
 */
export type Cut = {
  readonly key: string
  readonly drawn: DrawnTriangles
  /** The triangles under the attribute names a draw reads, built once with the resource and
   *  shared by everything that draws it; the vertices of a dynamic one are rewritten in place. */
  readonly geometry: Geometry
  readonly runtime: RuntimePrimitive
  /** Whether the material that wore it is double-sided: the same triangles with another side are another resource, since their distance field differs. */
  readonly doubleSided?: boolean
  readonly users: Set<Mesh>
  held: boolean
  /** Let go (`release`): its pages are served no more, and no mesh wears it again — a read that
   *  awaited it meanwhile cuts its content anew (`cutOf`). */
  released?: true
  /** A dynamic geometry's resource: its vertices are rewritten in place (`dynamic/dynamic.ts`). */
  readonly dynamic?: DynamicHeld
  /** A stand-in's (`standInFor`): how far it strays past the pixel error, in the mesh's units. */
  readonly standIn?: number
  /** A stand-in's own cut, once landed: no read wears the stand-in any more (`cutOf`), and the cut
   *  is let go with it where no mesh came to wear it (`release`). */
  replaced?: Cut
}

/**
 * The geometry table of a world. A mesh's triangles are read (`drawnTriangles`) once per geometry
 * version and way of reading, keyed by their content, and cut into pages only when no resource of
 * that key exists (`cutRuntimePrimitive`): two geometry objects of the same content share one set
 * of pages. A static surface is cut once, with its coarser levels, as a compiled scene's pages are:
 * its coarse roots, its finer pages streamed under the budget (`cutContent.ts`, `refinable`).
 * `counts.duplicates` says how often the table folded one onto another, `counts.cuts` how many cuts
 * it made. A dynamic geometry is read by `dynamic` instead, and never hashed; one its
 * rewrites turned dynamic is read here again once it rests on `clock` (`dynamic/dynamicSettle.ts`).
 * The page workers take its cuts in the order of `view`, the world's own (`CutOrder`).
 */
export function createWorldCuts(
  notices?: WorldNotices,
  clock?: Float64Array,
  view?: CutOrder['view'],
) {
  const state = newCutsState(notices, clock, view),
    { counts } = state
  const made = (cut: Cut) => void state.byKey.set(cut.key, Promise.resolve(cut))
  return joined({
    counts,
    dynamic: state.dynamic,
    /** The resource `mesh` draws, cut if no resource of its content exists; null when it draws
     *  no triangle. The mesh is counted among its users until it leaves. */
    of: (mesh: Mesh): Promise<Cut | null> => cutOf(state, mesh, made),
    /** The error, in the mesh's units, of the stand-in `mesh` shows while its own cut is on its
     *  way — a large static surface's coarse version, cut at once (`standInFor`) —; undefined while
     *  it shows none. `readingHolds` scales it as the mesh is placed (`MeshStandIn`). */
    standIn: ((mesh: Mesh) => state.drawnBy.get(mesh)?.standIn) satisfies MeshStandIn,
    /** The mesh no longer draws: its resource loses a user. */
    leave: (mesh: Mesh) => leave(state, mesh),
    /** A session reads `cut`'s pages, or no longer does. */
    hold: (cut: Cut, held: boolean) => hold(state, cut, held),
    /** `cut`, a resource the table does not name — a merged cell's (`assemblies/`) —, which no mesh
     *  draws any more, let go once no session reads it either: now, at its last hold (`hold`), or
     *  with the world (`dispose`), held among those `superseded` meanwhile. */
    release: (cut: Cut) => releaseUnnamed(state, cut),
    dispose: () => dispose(state),
  })
}

/** The world is gone: what it holds is let go, and a read still awaiting cuts and wears nothing
 *  (`cutOf`). */
function dispose(state: CutsState) {
  state.disposed = true
  state.dynamic.dispose()
  for (const mesh of [...state.drawnBy.keys()]) leave(state, mesh)
  for (const cut of [...state.superseded]) hold(state, cut, false)
  for (const cut of [...state.standIns]) hold(state, cut, false)
  for (const pending of state.byKey.values())
    void pending.then((cut) => {
      if (cut) hold(state, cut, false)
    })
}

/** An empty geometry table's state (`createWorldCuts`).
 *  @internal */
export function newCutsState(
  notices?: WorldNotices,
  clock?: Float64Array,
  view?: CutOrder['view'],
): CutsState {
  const counts = { duplicates: 0, cuts: 0 }
  return {
    view,
    byKey: new Map(),
    notices,
    readings: new WeakMap(),
    reads: createReadTurns(),
    drawnBy: new Map(),
    superseded: new Set(),
    standIns: new Set(),
    counts,
    dynamic: createWorldDynamic(notices, counts, clock),
    disposed: false,
    inFlight: new Set(),
  }
}

/** What a world's geometry table holds (`createWorldCuts`). */
export type CutsState = {
  /** The world's view its cuts are ranked by (`CutOrder`); none, each ranks as the first band. */
  view?: CutOrder['view']
  byKey: Map<string, Promise<Cut | null>>
  notices?: WorldNotices
  readings: WeakMap<Geometry, Map<string, Reading>>
  /** The fresh reads' turns of the main thread (`createReadTurns`). */
  reads: ReturnType<typeof createReadTurns>
  drawnBy: Map<Mesh, Cut>
  /** The resources the table names no more that a mesh or a session still reads, each let go at
   *  its last hold (`release`) or with the world: merged cells' their cells undid
   *  (`releaseUnnamed`). */
  superseded: Set<Cut>
  /** The stand-ins landed and not let go (`standInFor`): in no other table, a session's hold on
   *  one is let go with the world (`dispose`). */
  standIns: Set<Cut>
  counts: { duplicates: number; cuts: number }
  dynamic: ReturnType<typeof createWorldDynamic>
  /** The world is gone (`dispose`): nothing is cut nor worn any more. */
  disposed: boolean
  /** The fresh reads not handed their resource yet (`resourceFor`): one may bring the content of
   *  a cut no mesh wears (`afterReads`): each settles once it was handed it. */
  inFlight: Set<Promise<void>>
}

/** `cut` let go once no mesh draws it and no session reads it — once: its key may name a newer
 *  resource by then. */
function release(state: CutsState, cut: Cut) {
  if (cut.users.size || cut.held || cut.released) return
  cut.released = true
  served.release(cut.runtime.urls)
  handOver(cut.runtime.urls, false)
  cut.geometry.dispose()
  if (cut.standIn !== undefined) state.standIns.delete(cut)
  else if (!state.superseded.delete(cut)) state.byKey.delete(cut.key)
  state.dynamic.forget(cut)
  // A stand-in's last mesh gone once its own cut landed: the cut, which no mesh may have come to
  // wear, is let go too where none did (`afterReads`).
  if (cut.replaced) afterReads(state, cut.replaced)
}

/** `cut` let go once the reads that may wear it did (`release`): those that awaited it, within a
 *  task, and the fresh reads in flight as it is asked, which may bring its content from another
 *  geometry — one let go before would cut it all again. A read begun after is not waited for: on a
 *  load that never runs dry, some read always is. */
function afterReads(state: CutsState, cut: Cut) {
  const begun = [...state.inFlight]
  void Promise.all(begun)
    .then(yieldToEventLoop)
    .then(() => release(state, cut))
}

/** `cut`, which the table does not name and no mesh draws any more, let go — or, a session still
 *  reading it, kept among the resources the table names no more (`superseded`), which its last hold
 *  lets go (`release`), and the world's end otherwise. */
function releaseUnnamed(state: CutsState, cut: Cut) {
  release(state, cut)
  if (!cut.released) state.superseded.add(cut)
}

function leave(state: CutsState, mesh: Mesh) {
  const cut = state.drawnBy.get(mesh)
  if (!cut) return
  state.drawnBy.delete(mesh)
  cut.users.delete(mesh)
  release(state, cut)
}

function hold(state: CutsState, cut: Cut, held: boolean) {
  cut.held = held
  release(state, cut)
}

/** The resource of `content` on the pages of `runtime`, no mesh drawing it yet: the table's, and a
 *  merged cell's (`assemblies/assemblies.ts`). */
export function newResource(
  { key, drawn, doubleSided }: Pick<Cut, 'key' | 'drawn' | 'doubleSided'>,
  runtime: RuntimePrimitive,
): Cut {
  const geometry = hostGeometry(drawn)
  // Made where it was cut: the coplanar detector never makes them on this thread.
  if (runtime.flatFaces) holdFlatFaces(geometry, runtime.flatFaces)
  return {
    ...{ key, drawn, runtime, doubleSided, geometry },
    ...{ users: new Set<Mesh>(), held: false },
    ...(runtime.standIn !== undefined && { standIn: runtime.standIn }),
  }
}

/**
 * The resource a read of `cut`'s content wears first: its stand-in (`shown`) where that lands
 * before it — a large static surface's quick cut (`../../geometry/work/task.ts`, `standInCutOf`),
 * drawn under the same pixel error as its own cut, which takes seconds —, else the cut. Once the cut lands, the
 * stand-in is replaced: the meshes that wear it are read again (the geometry's listeners, as a
 * write asks), which wear the cut (`cutOf`), and it is let go with its last mesh — the cut with
 * it where no mesh came to wear it (`release`); the cut's pages take over from it (`handOver`),
 * none dithered as it arrives. A cut that failed, before its stand-in landed or after, leaves the
 * stand-in worn: nothing else of the mesh is drawn; one no read came to wear is let go.
 * @internal
 */
export function standInFor(state: CutsState, cut: Promise<Cut | null>, shown: Promise<Cut | null>) {
  // The cut once landed: undefined before, null where it failed.
  let landed: Cut | null | undefined
  void cut.then((made) => {
    landed = made
    // A read from now on wears the cut.
    firstWorn.delete(cut)
    void shown.then((coarse) => {
      if (!coarse) return
      if (!made) return afterReads(state, coarse)
      if (coarse.users.size) handOver(made.runtime.urls, true)
      coarse.replaced = made
      for (const mesh of coarse.users) mesh.geometry._listeners.emit()
      // Every mesh left the stand-in before its cut landed: none wears the cut.
      if (coarse.released) afterReads(state, made)
      else release(state, coarse)
    })
  })
  // A stand-in landed is kept among the live ones, let go with the world; at once, landed after it.
  void shown.then((coarse) => {
    if (!coarse) return
    state.standIns.add(coarse)
    if (state.disposed) release(state, coarse)
  })
  // The stand-in while its cut is on its way or where it failed; else the cut.
  const first = shown.then((coarse) => (coarse && !landed ? coarse : cut))
  // A cut that failed first waits for the stand-in.
  return Promise.race([cut.then((made) => made ?? first), first])
}

/** What a read of each cut with a stand-in wears first (`standInFor`). */
const firstWorn = new WeakMap<Promise<Cut | null>, Promise<Cut | null>>()
/** The order of each cut still asked (`CutOrder`): kept beside it until it lands. */
const orders = new WeakMap<Promise<Cut | null>, CutOrder>()
/** A box read by `meshWorldBox`. */
const seen = new Float64Array(6)
/** `order` widened by where `mesh` draws in the world, every placement of it (`meshWorldBox`): the
 *  box of all the meshes that asked the cut so far, none while no box is known; and by its load
 *  priority (`loadPriorityOf`): the highest of theirs, ranked as `loadRank` ranks it.
 *  @internal */
export function widenCutOrder(order: CutOrder, mesh: Mesh) {
  order.priority = Math.min(order.priority ?? LOAD_PRIORITY.deferred, loadPriorityOf(mesh))
  if (!meshWorldBox(mesh, seen)) return order
  const box = (order.box ??= seen.slice()) as Float64Array
  for (let k = 0; k < 3; k++) {
    box[k] = Math.min(box[k], seen[k])
    box[k + 3] = Math.max(box[k + 3], seen[k + 3])
  }
  return order
}
/** The own cut of a mesh whose stand-in was asked, `quick`, `shown` once landed: what `quick` answered
 *  where the store kept it (`../../geometry/work/task.ts`, `runCut`), else what `cut` makes in turn. */
async function ownCut(
  state: CutsState,
  order: CutOrder,
  { quick, shown }: { quick?: Promise<RuntimePrimitive | null>; shown?: Promise<Cut | null> },
  cut: () => Promise<RuntimePrimitive>,
) {
  const kept = await quick
  return kept && kept.standIn === undefined ? kept : afterStandIns(state, order, shown, cut)
}

/** What `mesh`, of the content that `pending` cuts, draws of it: the workers see where every mesh
 *  of it stands. Never a stand-in let go — its last mesh left before its cut landed —: the cut,
 *  awaited, ranked as any other as nothing draws the mesh any more; that cut failed, the stand-in
 *  let go, so that the read asks again (`cutOf`) and cuts it anew. */
function pendingFor(pending: Promise<Cut | null>, mesh: Mesh) {
  const order = orders.get(pending),
    first = firstWorn.get(pending)
  if (order) widenCutOrder(order, mesh)
  if (!first) return pending
  return first.then((cut) => {
    if (!cut?.released) return cut
    if (order) order.shown = false
    return pending.then((made) => made ?? cut)
  })
}

/** The resource of a content `mesh` draws, cut when the table holds none; a geometry object that
 *  is not the first to bring this content is counted as folded. A weight the cut left out on a
 *  joint past its skeleton's is told, once a cut (`noticeUnknownJoints`). */
function resourceOf(state: CutsState, content: Content, fresh: boolean, mesh: Mesh) {
  const { byKey, counts, notices } = state
  const { key, drawn, blended, doubleSided, levels } = content,
    packed = content.packed
  content.packed = null
  const pending = byKey.get(key)
  if (pending) {
    if (fresh) counts.duplicates++
    return pendingFor(pending, mesh)
  }
  // A content read again after its resource was released packs its triangles again.
  counts.cuts++
  const told = (runtime: RuntimePrimitive) => {
    const { unknownJoints } = runtime,
      joints = drawn.deformation?.skinJoints
    if (notices && unknownJoints && joints !== undefined)
      noticeUnknownJoints(notices, mesh, joints, unknownJoints)
    if (notices && runtime.deformedTreeRefused)
      noticeDeformedTreeRefused(notices, mesh, runtime.deformedTreeRefused)
    return runtime
  }
  const order = widenCutOrder({ view: state.view }, mesh)
  const bytes = packed ?? packDrawn(drawn, blended, levels)
  // A large static surface shows its stand-in first, or its own cut at once where the store kept it.
  const quick =
    sharedTriangles(bytes) >= STAND_IN_TRIANGLES
      ? cutRuntimePrimitive(bytes.slice(0), drawn, order, true).catch(() => null)
      : undefined
  const shown = quick?.then((runtime) =>
    runtime?.standIn === undefined
      ? null
      : newResource({ key: `${key}#standIn`, drawn, doubleSided }, runtime),
  )
  const cut: Promise<Cut | null> = ownCut(state, order, { quick, shown }, () =>
    cutRuntimePrimitive(bytes, drawn, order),
  ).then(
    (runtime) => (
      orders.delete(cut),
      runtime && newResource({ key, drawn, doubleSided }, told(runtime))
    ),
    // A failed cut is said by the mesh's name (`noticeCutFailed`) and kept by the table under no
    // key: the next mesh with this content tries again.
    (error: unknown) => {
      orders.delete(cut)
      if (byKey.get(key) === cut) byKey.delete(key)
      if (notices) noticeCutFailed(notices, mesh, error)
      return null
    },
  )
  byKey.set(key, cut)
  orders.set(cut, order)
  if (!shown) return cut
  const first = standInFor(state, cut, shown)
  firstWorn.set(cut, first)
  return first
}

/** What `cut` makes, at once for a mesh with no stand-in `shown`, or whose stand-in failed. Its own
 *  cut, seconds of every worker, waits for the stand-ins of the reads begun: what shows nothing yet
 *  is cut first. None once the world closed meanwhile.
 *  @internal */
export async function afterStandIns(
  state: Pick<CutsState, 'inFlight' | 'disposed'>,
  order: CutOrder,
  shown: Promise<Cut | null> | undefined,
  cut: () => Promise<RuntimePrimitive>,
) {
  if (!shown) return cut()
  if (await shown) {
    order.shown = true
    await Promise.all(state.inFlight)
  }
  return state.disposed ? null : cut()
}

/** `mesh` draws `cut`, or nothing: it leaves the resource it drew before — once it wears `cut`, so
 *  a resource let go with its last mesh never takes the one that mesh moved to (`release`). */
function wear(state: CutsState, mesh: Mesh, cut: Cut | null) {
  const before = state.drawnBy.get(mesh)
  if (cut) {
    cut.users.add(mesh)
    state.drawnBy.set(mesh, cut)
  } else state.drawnBy.delete(mesh)
  if (before && before !== cut) {
    before.users.delete(mesh)
    release(state, before)
  }
  return cut
}

/**
 * The resource `mesh` draws (`createWorldCuts.of`), worn; `made` hears each dynamic one made. Never
 * one let go while this read awaited it — its last mesh moved on meanwhile, another read of the
 * burst wearing the content it left —, whose pages no session can read: that content is read
 * again, and cut anew where no live resource holds it, its pages streamed as new ones. None once
 * the world is gone: what it awaited was let go with it, and nothing is cut for it any more. None
 * where its read failed (`refused`), as where its cut failed: the mesh leaves what it drew —
 * nothing of it to draw, as a load that fails completes empty —, and what waits on it waits no more.
 */
async function cutOf(state: CutsState, mesh: Mesh, made: (cut: Cut) => void) {
  let cut: Cut | null
  do cut = await resourceFor(state, mesh, made)
  while (cut?.released || cut?.replaced)
  return state.disposed ? null : wear(state, mesh, cut)
}

/** The turn `mesh`'s geometry is read at: its load priority, and the corners it draws. */
const turnOf = (mesh: Mesh) => ({
  priority: loadPriorityOf(mesh),
  corners: mesh.geometry.index?.count ?? mesh.geometry.attributes.position?.count,
})

/** A read that failed, said by name — once per read, whatever number of meshes shares it
 *  (`resourceFor`) —: nothing to draw (`cutOf`). */
function refused(state: CutsState, error: unknown) {
  if (state.notices)
    noticeRefused(state.notices, 'the geometry of a mesh', `its read failed: ${error}`)
  return null
}

/** The resource `mesh`'s geometry, read as it reads it, is cut into now (`cutOf`); where its
 *  corners are read, an index naming a vertex the geometry does not hold is told
 *  (`noticeMissingVertices`). A fresh read runs at its turn of the main thread (`reads`): it reads
 *  the geometry asked as it stands then, filed under the version it read, and a mesh asking it
 *  before that turn shares it, whatever version it asks at. */
async function resourceFor(state: CutsState, mesh: Mesh, made: (cut: Cut) => void) {
  const { dynamic, readings, notices } = state
  const asked = readingOf(mesh),
    { key: way, options, blended } = asked
  if (dynamic.wants(mesh)) return dynamic.of(mesh, way, options, blended, made)
  const ways = readings.get(mesh.geometry) ?? new Map<string, Reading>()
  readings.set(mesh.geometry, ways)
  let reading = ways.get(way)
  const fresh = !reading || (!reading.waiting && reading.version !== mesh.geometry.version)
  if (fresh) {
    const { geometry, primitive } = mesh
    const turn = { version: geometry.version, waiting: true, asked: turnOf(mesh) }
    // One read for the meshes of the burst that share it: one that fails (no digest on this origin)
    // is said once, nothing to draw, and forgotten — the next asks again. None once the world is
    // gone by its turn.
    const read: Promise<Content | null> = state.reads
      .read(() => {
        turn.version = geometry.version
        turn.waiting = false
        if (state.disposed) return null
        if (notices) noticeMissingVertices(notices, mesh, geometry)
        const drawn = drawnTriangles(geometry, primitive, options)
        return drawn && readContent(drawn, asked)
      }, turn.asked)
      .catch((error: unknown) => {
        if (ways.get(way)?.read === read) ways.delete(way)
        return refused(state, error)
      })
    reading = Object.assign(turn, { read })
    ways.set(way, reading)
  } else state.reads.sooner(reading!.asked, loadPriorityOf(mesh))
  const handed = fresh ? createDeferred<void>() : undefined
  if (handed) state.inFlight.add(handed.promise)
  try {
    const content = await reading!.read
    // The world gone while its content was read: nothing is cut for it (`cutOf`).
    return content && !state.disposed ? resourceOf(state, content, fresh, mesh) : null
  } finally {
    if (handed) {
      state.inFlight.delete(handed.promise)
      handed.resolve()
    }
  }
}
