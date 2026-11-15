import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import {
  drawnTriangles,
  type DrawnTriangles,
} from '../../../../sdk-core/src/world/geometry/drawn.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { hostGeometry } from './geometry.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Sprite } from '../../../../sdk-core/src/world/object/sprite.ts'
import { sha256Hex } from '../../geometry/streaming/sha256Hex.ts'
import { drawnKind } from '../../../../sdk-core/src/world/geometry/drawnKind.ts'
import {
  cutRuntimePrimitive,
  type RuntimePrimitive,
} from '../../geometry/runtime/runtimePrimitive.ts'
import { packDrawn } from '../../geometry/runtime/runtimePack.ts'
import { composesWithBackground } from '../../../../sdk-core/src/world/constants/index.ts'
import { firstMaterial } from '../../../../sdk-core/src/contracts/material.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { createWorldDynamic, type DynamicHeld } from './dynamic/dynamic.ts'
import { behind } from '../../gpu/core/behind.ts'
import { served } from '../../geometry/streaming/served.ts'
import { longTaskSlots } from '../../geometry/work/host.ts'
import { createBuildRoom } from './buildRoom.ts'
import { noticeRefused, type WorldNotices } from '../../diagnostic/world/worldNotices.ts'
import {
  noticeCutFailed,
  noticeMissingVertices,
  noticeUnknownJoints,
} from '../../diagnostic/world/worldNotices.ts'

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
  /** The content key the table holds it under, where it is not its own: a refined resource's, whose
   *  pages, under a key of their own, are seated apart from the first (`refine`). */
  readonly content?: string
}

/** The fields of `material` that change the triangles a mesh draws of its geometry
 *  (`drawnTriangles`): a point's size, a face's wireframe or flat normals, a dashed line's kind. */
export const drawnOptionsOf = (material: Material) => ({
  size: material.size as number | undefined,
  wireframe: material.wireframe === true,
  flat: material.flatShading === true,
  dashed: material.kind === 'lineDashed',
})

/**
 * What decides a mesh's triangles, beside its geometry: how it reads it, the material fields
 * that turn a point into an octahedron, a face into its wireframe or its flat normals, and a
 * dashed line's kind, whose quads carry their distance along the line, and a sprite's centre,
 * which moves its quad about its origin, and whether its material is double-sided (a mesh open on one side has no inside). A line's width and its dash lengths are not among them:
 * the rasters widen its quads on screen and cut its dashes; nor a sprite's rotation, which the
 * rasters apply. Whether it blends sets the grid its pages sit on (`cutDrawnTriangles`). Two
 * meshes equal on these draw the same pages, whatever else they wear — but the waves that carry one
 * (`mesh.waves`): they move its vertices after the cut, which the error of a coarser level does not
 * hold, so a carried surface is cut on its own, with no level (`refinable`). Nor the skeleton
 * that bends it, but for its joints: its cut leaves out a weight on a joint past them, as the
 * compiler does (`DrawnDeformation.skinJoints`).
 */
function readingOf(mesh: Mesh) {
  const material = firstMaterial(mesh.material)!
  const center = mesh instanceof Sprite ? mesh.center : undefined
  const options = {
    ...drawnOptionsOf(material),
    center: center ? ([center.x, center.y] as const) : undefined,
    skinJoints: mesh.skeleton?.bones.length,
  }
  // Drawn blended as its surface is (`materials/surface.ts`): a mode that composes with the background
  // blends whatever `transparent` says.
  const blended = material.transparent === true || composesWithBackground(material.blending)
  const doubleSided = material.side === 'double'
  const carried = !!mesh.waves
  const key = [mesh.primitive, blended, doubleSided, carried, ...Object.values(options)].join('|')
  return { key, options, blended, doubleSided, carried }
}

/** Drawn triangles, packed once (`packDrawn`): the digest of that buffer is their content key,
 *  and the buffer itself is what the cut is handed — then yielded, and dropped here. */
type Content = {
  key: string
  drawn: DrawnTriangles
  blended: boolean
  doubleSided: boolean
  /** Carried by waves (`readingOf`): cut with no level. */
  carried: boolean
  packed: ArrayBuffer | null
}

async function readContent(
  drawn: DrawnTriangles,
  blended: boolean,
  doubleSided: boolean,
  carried: boolean,
): Promise<Content> {
  const packed = packDrawn(drawn, blended, false)
  // A kind that is not faces shares no resource with the same bytes read as faces.
  const kind = drawnKind(drawn)
  return {
    key:
      (doubleSided ? '2:' : '') +
      (carried ? 'waves:' : '') +
      (kind === 'faces' ? '' : `${kind}:`) +
      (await sha256Hex(packed)),
    drawn,
    blended,
    doubleSided,
    carried,
    packed,
  }
}

type Reading = { version: number; read: Promise<Content | null> }

/**
 * The geometry table of a world. A mesh's triangles are read (`drawnTriangles`) once per geometry
 * version and way of reading, keyed by their content, and cut into pages only when no resource of
 * that key exists (`cutRuntimePrimitive`): two geometry objects of the same content share one set
 * of pages; `counts.duplicates` says how often the table folded one onto another, `counts.cuts` how
 * many cuts it made. A dynamic geometry is read by `dynamic` instead, and never hashed; one its
 * rewrites turned dynamic is read here again once it rests on `clock` (`dynamic/dynamicSettle.ts`).
 */
export function createWorldCuts(notices?: WorldNotices, clock?: Float64Array) {
  const counts = { duplicates: 0, cuts: 0 }
  const state: CutsState = {
    byKey: new Map(),
    rooted: () => {},
    reread: () => {},
    unrefined: new WeakSet(),
    notices,
    readings: new WeakMap(),
    drawnBy: new Map(),
    superseded: new Set(),
    refinedOf: new WeakMap(),
    pending: Promise.resolve(),
    ...{ asked: 0, turns: new Map(), room: refinementRoom() },
    counts,
    dynamic: createWorldDynamic(notices, counts, clock),
    disposed: false,
  }
  const made = (cut: Cut) => void state.byKey.set(cut.key, Promise.resolve(cut))
  return joined({
    counts,
    dynamic: state.dynamic,
    /** Hears each mesh whose resource took its roots, cut with no level (`refine`). */
    set rooted(rooted: (mesh: Mesh) => void) {
      state.rooted = rooted
    },
    /** Hears each mesh whose resource was refined: it is seated on the refined pages (`refine`). */
    set reread(reread: (mesh: Mesh) => void) {
      state.reread = reread
    },
    /** The resource `mesh` draws, cut if no resource of its content exists; null when it draws
     *  no triangle. The mesh is counted among its users until it leaves. */
    of: (mesh: Mesh): Promise<Cut | null> => cutOf(state, mesh, made),
    /** The mesh no longer draws: its resource loses a user. */
    leave: (mesh: Mesh) => leave(state, mesh),
    /** Settles once the refinements asked so far are done (`refine`). */
    refined: () => state.pending,
    /** The refinements asked so far: the number of the last. */
    get asked() {
      return state.asked
    },
    /** What settles once the refinement numbered `asked` and every one asked before it are done,
     *  none where they are: a mesh drawn on its one level is not the image the world will draw
     *  (`readiness.ts`). Their swaps run in ask order, so the last one's says it of all. */
    through: (asked: number): Promise<unknown> | undefined => state.turns.get(asked),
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
  for (const pending of state.byKey.values())
    void pending.then((cut) => {
      if (cut) hold(state, cut, false)
    })
}

/** What a world's geometry table holds (`createWorldCuts`). */
type CutsState = {
  byKey: Map<string, Promise<Cut | null>>
  /** A mesh whose resource took its roots (`refine`): what a run-time assembly climbs from. */
  rooted: (mesh: Mesh) => void
  /** The refinable resources no mesh wore yet, and those no mesh drew as their refinement was built
   *  or swapped in: refined once one wears them (`wear`). */
  unrefined: WeakSet<Cut>
  /** A mesh whose resource was refined, read again by the contents alone: nothing else of it
   *  changed (`refine`). */
  reread: (mesh: Mesh) => void
  notices?: WorldNotices
  readings: WeakMap<Geometry, Map<string, Reading>>
  drawnBy: Map<Mesh, Cut>
  /** The resources the table names no more that a mesh or a session still reads, each let go at
   *  its release (`release`) or with the world: those their refinements replaced, and merged cells'
   *  their cells undid (`releaseUnnamed`). */
  superseded: Set<Cut>
  /** Each superseded resource's refinement: let go with it when no mesh came to wear it — its
   *  content cut anew before the reread landed (`release`). */
  refinedOf: WeakMap<Cut, Cut>
  /** The refinements' swaps, one after another in ask order (`refine`, `behind`). */
  pending: Promise<unknown>
  /** The refinements asked so far: the last one's number. */
  asked: number
  /** Each refinement whose swap is not over, by its number: its swap. */
  turns: Map<number, Promise<unknown>>
  /** The room the refinements are cut in (`refinementRoom`). */
  room: ReturnType<typeof createBuildRoom>
  counts: { duplicates: number; cuts: number }
  dynamic: ReturnType<typeof createWorldDynamic>
  /** The world is gone (`dispose`): nothing is cut nor worn any more. */
  disposed: boolean
}

/** `cut` let go once no mesh draws it and no session reads it — once: its key may name a newer
 *  resource by then. */
function release(state: CutsState, cut: Cut) {
  if (cut.users.size || cut.held || cut.released) return
  cut.released = true
  served.release(cut.runtime.urls)
  cut.geometry.dispose()
  if (!state.superseded.delete(cut)) state.byKey.delete(cut.content ?? cut.key)
  state.dynamic.forget(cut)
  // Its refinement, which no mesh wears nor session reads, goes with it.
  const refined = state.refinedOf.get(cut)
  if (refined) release(state, refined)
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
export const newResource = (
  { key, drawn, doubleSided, content }: Pick<Cut, 'key' | 'drawn' | 'doubleSided' | 'content'>,
  runtime: RuntimePrimitive,
): Cut => ({
  ...{ key, drawn, runtime, doubleSided, geometry: hostGeometry(drawn) },
  ...(content !== undefined && { content }),
  ...{ users: new Set<Mesh>(), held: false },
})

/** Whether the run-time cut builds coarser levels of a resource: opaque faces that do not deform
 *  (`geometry-rust/src/runtime.rs`, `cut`). */
const refinable = (drawn: DrawnTriangles, blended: boolean) =>
  !blended && !drawn.deformation && drawnKind(drawn) === 'faces'

/** The most triangles the refinements admitted at once hold together (`refinementRoom`): each
 *  holds its source and its simplifier's state in a worker, then its pages until its swap. Declared,
 *  not derived: about a million, what one refinement of a large mesh made in code holds alone; a
 *  mesh past it is refined alone. */
const REFINING_TRIANGLES = 1 << 20

/**
 * The room a world's refinements are cut in (`createBuildRoom`): the pool's workers but one — one
 * stays free for a first cut, a cell, a texture tile a frame waits on (`longTaskSlots`) —, and
 * `REFINING_TRIANGLES` at most together. A refinement holds its room from its admission until its
 * swap is over: the earliest not swapped is always admitted — every one before it gave its room
 * back —, so the swaps, in ask order, never wait on one another's room.
 */
const refinementRoom = () => createBuildRoom(longTaskSlots, REFINING_TRIANGLES)

/**
 * Cuts `first`, a static surface drawn on one level, again with its coarser levels once a mesh
 * wears it (`wear`), in a page worker beside the refinements asked before it (`refinementRoom`), and
 * swaps it in at its turn, in the order they were asked — whatever order the workers answer in, the
 * session's catalogue grows as it would one at a time. The refined resource takes the key and keeps
 * the first one's tree for the
 * rays — the same triangles —; each mesh drawing the first is read again by the contents
 * (`reread`), which seats it on the refined pages — its physics and its lights hear nothing, no
 * triangle of it having changed —; the first is let go once its meshes left it (`superseded`). One
 * no mesh draws as it is admitted — a session holding it alone — waits, refined once a mesh wears
 * it again (`unrefined`); one of a single cluster, which builds no level, keeps the first and takes
 * its roots, what a run-time assembly climbs from (`assemblies/cells.ts`). Each is on its way, by
 * its number, from its ask till its swap is over (`turns`): a wait for the world's image waits for
 * those asked before it looked (`through`).
 */
function refine(state: CutsState, first: Cut, pending: Promise<Cut | null>) {
  const number = ++state.asked
  const triangles = first.drawn.indices.length / 3
  // A refinement that fails keeps the first; its swap hides no error.
  const levels = state.room
    .admit(triangles)
    .then(() => levelsOf(state, first, pending))
    .catch(() => null)
  // Off its way, its room given back, before the chain settles: a wait the chain ends reads it over.
  const turn = () =>
    levels
      .then((runtime) => swapIn(state, first, pending, runtime))
      .finally(() => {
        state.turns.delete(number)
        state.room.over(triangles)
      })
  const swapped = behind(state, turn)
  state.turns.set(number, swapped)
  // A swap that fails is said, the chain left settled for the next refinement.
  void swapped.catch(
    (error) => state.notices && noticeRefused(state.notices, 'the levels of a mesh', `${error}`),
  )
}

/** `first` cut again with its coarser levels once admitted (`refine`), `pending` the cut its key
 *  named when it was asked: none where another resource took the key since, nor where no mesh draws
 *  it — refined once one wears it again (`unrefined`). */
async function levelsOf(state: CutsState, first: Cut, pending: Promise<Cut | null>) {
  if (state.byKey.get(first.key) !== pending) return null
  if (!first.users.size) return (state.unrefined.add(first), null)
  return cutRuntimePrimitive(packDrawn(first.drawn, false, true), first.drawn)
}

/** The refinement of `first`, `runtime`, swapped in at its turn (`refine`): let go where another
 *  resource took the key or no mesh draws `first` any more — refined again once one wears it
 *  (`unrefined`) —; where it built no level, `first` takes its roots alone. */
function swapIn(
  state: CutsState,
  first: Cut,
  pending: Promise<Cut | null>,
  runtime: RuntimePrimitive | null,
) {
  if (!runtime) return
  const current = state.byKey.get(first.key) === pending
  const stale = !current || !first.users.size
  if (stale || !runtime.primitive.structure?.groups.length) {
    served.release(runtime.urls)
    if (stale) return void (current && state.unrefined.add(first))
    if (!runtime.roots) return
    first.runtime.roots = runtime.roots
    for (const mesh of first.users) state.rooted(mesh)
    return
  }
  const { rayTracing } = first.runtime.primitive
  if (rayTracing) runtime.primitive.rayTracing = rayTracing
  const refined = newResource({ ...first, key: `${first.key}/levels`, content: first.key }, runtime)
  state.superseded.add(first)
  state.refinedOf.set(first, refined)
  state.byKey.set(first.key, Promise.resolve(refined))
  for (const mesh of first.users) state.reread(mesh)
}

/** The resource of a content `mesh` draws, cut when the table holds none; a geometry object that
 *  is not the first to bring this content is counted as folded. A weight the cut left out on a
 *  joint past its skeleton's is told, once a cut (`noticeUnknownJoints`). */
function resourceOf(state: CutsState, content: Content, fresh: boolean, mesh: Mesh) {
  const { byKey, counts, notices } = state
  const { key, drawn, blended, doubleSided, carried } = content,
    packed = content.packed
  content.packed = null
  const pending = byKey.get(key)
  if (pending) {
    if (fresh) counts.duplicates++
    return pending
  }
  // A content read again after its resource was released packs its triangles again.
  counts.cuts++
  const told = (runtime: RuntimePrimitive) => {
    const { unknownJoints } = runtime,
      joints = drawn.deformation?.skinJoints
    if (notices && unknownJoints && joints !== undefined)
      noticeUnknownJoints(notices, mesh, joints, unknownJoints)
    return runtime
  }
  const cut: Promise<Cut | null> = cutRuntimePrimitive(
    packed ?? packDrawn(drawn, blended, false),
    drawn,
  ).then(
    (runtime) => newResource({ key, drawn, doubleSided }, told(runtime)),
    // A failed cut is said by the mesh's name (`noticeCutFailed`) and kept by the table under no
    // key: the next mesh with this content tries again.
    (error: unknown) => {
      if (byKey.get(key) === cut) byKey.delete(key)
      if (notices) noticeCutFailed(notices, mesh, error)
      return null
    },
  )
  byKey.set(key, cut)
  // Refined once a mesh wears it (`wear`): admitted at once, its build finds that mesh among its users.
  if (!carried && refinable(drawn, blended))
    void cut.then((first) => void (first && state.unrefined.add(first)))
  return cut
}

/** `mesh` draws `cut`, or nothing: it leaves the resource it drew before — once it wears `cut`, so
 *  a first resource let go with its last mesh never takes the refinement that mesh moved to
 *  (`release`). */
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
  // A resource just cut, or whose refinement found no mesh, is refined now one wears it.
  if (cut && state.unrefined.delete(cut)) refine(state, cut, state.byKey.get(cut.key)!)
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
  while (cut?.released)
  return state.disposed ? null : wear(state, mesh, cut)
}

/** A read that failed, said by name — once per read, whatever number of meshes shares it
 *  (`resourceFor`) —: nothing to draw (`cutOf`). */
function refused(state: CutsState, error: unknown) {
  if (state.notices)
    noticeRefused(state.notices, 'the geometry of a mesh', `its read failed: ${error}`)
  return null
}

/** The resource `mesh`'s geometry, read as it reads it, is cut into now (`cutOf`); where its
 *  corners are read, an index naming a vertex the geometry does not hold is told
 *  (`noticeMissingVertices`). */
async function resourceFor(state: CutsState, mesh: Mesh, made: (cut: Cut) => void) {
  const { dynamic, readings, notices } = state
  const { key: way, options, blended, doubleSided, carried } = readingOf(mesh)
  if (dynamic.wants(mesh)) return dynamic.of(mesh, way, options, blended, made)
  const ways = readings.get(mesh.geometry) ?? new Map<string, Reading>()
  readings.set(mesh.geometry, ways)
  let reading = ways.get(way)
  const fresh = !reading || reading.version !== mesh.geometry.version
  if (fresh) {
    if (notices) noticeMissingVertices(notices, mesh)
    const { geometry, primitive } = mesh
    // One read for the meshes of the burst that share it: one that fails (no digest on this origin)
    // is said once, nothing to draw, and forgotten — the next asks again.
    const read: Promise<Content | null> = (async () => {
      const drawn = drawnTriangles(geometry, primitive, options)
      return drawn && readContent(drawn, blended, doubleSided, carried)
    })().catch((error: unknown) => {
      if (ways.get(way)?.read === read) ways.delete(way)
      return refused(state, error)
    })
    reading = { version: geometry.version, read }
    ways.set(way, reading)
  }
  const content = await reading!.read
  // The world gone while its content was read: nothing is cut for it (`cutOf`).
  const resource = content && !state.disposed ? await resourceOf(state, content, fresh, mesh) : null
  // A resource its refinement replaced while this read awaited it: the refined one is worn.
  const refined =
    resource && state.superseded.has(resource) && (await state.byKey.get(resource.key))
  return refined || resource
}
