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
import { composesWithBackground } from '../../materials/surface/materialBlending.ts'
import { firstMaterial } from '../../../../sdk-core/src/contracts/material.ts'
import { createWorldDynamic, type DynamicHeld } from './dynamic/dynamic.ts'
import { behind } from '../../gpu/core/behind.ts'
import { served } from '../../geometry/streaming/served.ts'
import { noticeRefused, type WorldNotices } from '../../diagnostic/world/worldNotices.ts'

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

/**
 * What decides a mesh's triangles, beside its geometry: how it reads it, the material fields
 * that turn a point into an octahedron, a face into its wireframe or its flat normals, and a
 * dashed line's kind, whose quads carry their distance along the line, and a sprite's centre,
 * which moves its quad about its origin, and whether its material is double-sided (a mesh open on one side has no inside). A line's width and its dash lengths are not among them:
 * the rasters widen its quads on screen and cut its dashes; nor a sprite's rotation, which the
 * rasters apply. Whether it blends sets the grid its pages sit on (`cutDrawnTriangles`). Two
 * meshes equal on these draw the same pages, whatever else they wear — but the waves that carry one
 * (`mesh.waves`): they move its vertices after the cut, which the error of a coarser level does not
 * hold, so a carried surface is cut on its own, with no level (`refinable`).
 */
function readingOf(mesh: Mesh) {
  const material = firstMaterial(mesh.material)!
  const center = mesh instanceof Sprite ? mesh.center : undefined
  const options = {
    size: material.size as number | undefined,
    wireframe: material.wireframe === true,
    flat: material.flatShading === true,
    dashed: material.kind === 'lineDashed',
    center: center ? ([center.x, center.y] as const) : undefined,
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
 * rewrites turned dynamic is read here again once it rests (`dynamic/dynamicSettle.ts`), on `clock`
 * (`quietWindow.ts`).
 */
export function createWorldCuts(notices?: WorldNotices, clock?: () => number) {
  const state = newCutsState(notices, clock),
    { counts } = state
  const made = (cut: Cut) => void state.byKey.set(cut.key, Promise.resolve(cut))
  return {
    counts,
    dynamic: state.dynamic,
    /** Hears each mesh whose resource took its roots, cut with no level (`refine`). */
    set rooted(rooted: (mesh: Mesh) => void) {
      state.rooted = rooted
    },
    /** Hears each mesh whose resource was refined: it is seated on the refined pages (`refine`); and
     *  each mesh whose geometry went back to the static path: it is cut static (`dynamic`). */
    set reread(reread: (mesh: Mesh) => void) {
      state.reread = reread
    },
    /** Asks a frame for a geometry turned dynamic that waits to rest (`dynamic/dynamicSettle.ts`). */
    set wake(wake: () => void) {
      state.wake = wake
    },
    /** The resource `mesh` draws, cut if no resource of its content exists; null when it draws
     *  no triangle. The mesh is counted among its users until it leaves. */
    of: (mesh: Mesh): Promise<Cut | null> => cutOf(state, mesh, made),
    /** The mesh no longer draws: its resource loses a user. */
    leave: (mesh: Mesh) => leave(state, mesh),
    /** Settles once the refinements asked so far are done (`refine`). */
    refined: () => state.pending,
    /** A session reads `cut`'s pages, or no longer does. */
    hold: (cut: Cut, held: boolean) => hold(state, cut, held),
    /** `cut` is let go once no mesh draws it and no session reads it. */
    release: (cut: Cut) => release(state, cut),
    dispose() {
      state.dynamic.dispose()
      for (const mesh of [...state.drawnBy.keys()]) leave(state, mesh)
      for (const cut of [...state.superseded]) hold(state, cut, false)
      for (const pending of state.byKey.values())
        void pending.then((cut) => {
          if (cut) hold(state, cut, false)
        })
    },
  }
}

/** A world's geometry table before any mesh was read, on `clock` (`createWorldCuts`). */
function newCutsState(notices: WorldNotices | undefined, clock: (() => number) | undefined) {
  const counts = { duplicates: 0, cuts: 0 }
  const state: CutsState = {
    byKey: new Map(),
    rooted: () => {},
    reread: () => {},
    wake: () => {},
    unrefined: new WeakSet(),
    notices,
    readings: new WeakMap(),
    drawnBy: new Map(),
    superseded: new Set(),
    refinedOf: new WeakMap(),
    pending: Promise.resolve(),
    counts,
    // A geometry back on the static path has its meshes read again, as a refined one's (`reread`).
    dynamic: createWorldDynamic(notices, counts, {
      clock,
      reread: (mesh) => state.reread(mesh),
      wake: () => state.wake(),
    }),
  }
  return state
}

/** What a world's geometry table holds (`createWorldCuts`). */
type CutsState = {
  byKey: Map<string, Promise<Cut | null>>
  /** A mesh whose resource took its roots (`refine`): what a run-time assembly climbs from. */
  rooted: (mesh: Mesh) => void
  /** The resources no mesh drew by their refinement's turn: refined once one wears them again. */
  unrefined: WeakSet<Cut>
  /** A mesh whose resource was refined, read again by the contents alone: nothing else of it
   *  changed (`refine`); or whose geometry went back to the static path (`dynamic`). */
  reread: (mesh: Mesh) => void
  /** Asks the world a frame (`dynamic`). */
  wake: () => void
  notices?: WorldNotices
  readings: WeakMap<Geometry, Map<string, Reading>>
  drawnBy: Map<Mesh, Cut>
  /** The resources their refinements replaced that a mesh or a session still reads. */
  superseded: Set<Cut>
  /** Each superseded resource's refinement: let go with it when no mesh came to wear it — its
   *  content cut anew before the reread landed (`release`). */
  refinedOf: WeakMap<Cut, Cut>
  /** The refinements, one after another (`refine`, `behind`). */
  pending: Promise<unknown>
  counts: { duplicates: number; cuts: number }
  dynamic: ReturnType<typeof createWorldDynamic>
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

/**
 * Cuts `first`, a static surface drawn on one level, again with its coarser levels, behind the
 * refinements before it: one holds one page worker at most. The refined resource takes the key and
 * keeps the first one's tree for the rays — the same triangles —; each mesh drawing the first is
 * read again by the contents (`reread`), which seats it on the refined pages — its physics and its
 * lights hear nothing, no triangle of it having changed —; the first is let go once its meshes left
 * it (`superseded`). One no mesh draws by its turn — a session holding it alone — waits, refined
 * once a mesh wears it again (`unrefined`); one of a single cluster, which builds no level, keeps the
 * first and takes its roots, what a run-time assembly climbs from (`assemblies/cells.ts`).
 */
function refine(state: CutsState, first: Cut, pending: Promise<Cut | null>) {
  const current = () => state.byKey.get(first.key) === pending
  const wait = () => void (current() && state.unrefined.add(first))
  void behind(state, async () => {
    if (!current()) return
    if (!first.users.size) return wait()
    // A refinement that fails keeps the first; the swap below hides no error.
    const runtime = await cutRuntimePrimitive(
      packDrawn(first.drawn, false, true),
      first.drawn,
    ).catch(() => null)
    if (!runtime) return
    const stale = !current() || !first.users.size
    if (stale || !runtime.primitive.structure?.groups.length) {
      served.release(runtime.urls)
      if (stale) return wait()
      if (!runtime.roots) return
      first.runtime.roots = runtime.roots
      for (const mesh of first.users) state.rooted(mesh)
      return
    }
    const { rayTracing } = first.runtime.primitive
    if (rayTracing) runtime.primitive.rayTracing = rayTracing
    const refined = newResource(
      { ...first, key: `${first.key}/levels`, content: first.key },
      runtime,
    )
    state.superseded.add(first)
    state.refinedOf.set(first, refined)
    state.byKey.set(first.key, Promise.resolve(refined))
    for (const mesh of first.users) state.reread(mesh)
    // A swap that fails is said, the chain left settled for the next refinement.
  }).catch(
    (error) => state.notices && noticeRefused(state.notices, 'the levels of a mesh', `${error}`),
  )
}

/** The resource of a content, cut when the table holds none; a geometry object that is not
 *  the first to bring this content is counted as folded. */
function resourceOf(state: CutsState, content: Content, fresh: boolean) {
  const { byKey, counts } = state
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
  const cut: Promise<Cut | null> = cutRuntimePrimitive(
    packed ?? packDrawn(drawn, blended, false),
    drawn,
  ).then(
    (runtime) => newResource({ key, drawn, doubleSided }, runtime),
    // A failed cut leaves no trace: the next mesh with this content tries again.
    () => {
      if (byKey.get(key) === cut) byKey.delete(key)
      return null
    },
  )
  byKey.set(key, cut)
  if (!carried && refinable(drawn, blended))
    void cut.then((first) => first && refine(state, first, cut))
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
  // A resource whose refinement found no mesh is refined now one wears it.
  if (cut && state.unrefined.delete(cut)) refine(state, cut, state.byKey.get(cut.key)!)
  return cut
}

/**
 * The resource `mesh` draws (`createWorldCuts.of`), worn; `made` hears each dynamic one made. Never
 * one let go while this read awaited it — its last mesh moved on meanwhile, another read of the
 * burst wearing the content it left —, whose pages no session can read: that content is read
 * again, and cut anew where no live resource holds it, its pages streamed as new ones.
 */
async function cutOf(state: CutsState, mesh: Mesh, made: (cut: Cut) => void) {
  let cut: Cut | null
  do cut = await resourceFor(state, mesh, made)
  while (cut?.released)
  return wear(state, mesh, cut)
}

/** The resource `mesh`'s geometry, read as it reads it, is cut into now (`cutOf`). */
async function resourceFor(state: CutsState, mesh: Mesh, made: (cut: Cut) => void) {
  const { dynamic, readings } = state
  const { key: way, options, blended, doubleSided, carried } = readingOf(mesh)
  if (dynamic.wants(mesh)) return dynamic.of(mesh, way, options, blended, made)
  const ways = readings.get(mesh.geometry) ?? new Map<string, Reading>()
  readings.set(mesh.geometry, ways)
  let reading = ways.get(way)
  const fresh = !reading || reading.version !== mesh.geometry.version
  if (fresh) {
    const drawn = drawnTriangles(mesh.geometry, mesh.primitive, options)
    const read = drawn ? readContent(drawn, blended, doubleSided, carried) : Promise.resolve(null)
    reading = { version: mesh.geometry.version, read }
    ways.set(way, reading)
    // A read that failed (no digest on this origin) is forgotten: the next asks again.
    read.catch(() => ways.get(way)?.read === read && ways.delete(way))
  }
  const content = await reading!.read
  const resource = content ? await resourceOf(state, content, fresh) : null
  // A resource its refinement replaced while this read awaited it: the refined one is worn.
  const refined =
    resource && state.superseded.has(resource) && (await state.byKey.get(resource.key))
  return refined || resource
}
