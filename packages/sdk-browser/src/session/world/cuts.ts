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
import { served } from '../../geometry/streaming/served.ts'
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
  /** Cut with its coarser levels (`refinable`); never where waves carry it (`readingOf`). */
  levels: boolean
  packed: ArrayBuffer | null
}

/** Whether the run-time cut builds coarser levels of a resource: opaque faces that do not deform
 *  (`geometry-rust/src/runtime.rs`, `cut`) and that no wave carries (`readingOf`). */
const refinable = (drawn: DrawnTriangles, blended: boolean, carried: boolean) =>
  !carried && !blended && !drawn.deformation && drawnKind(drawn) === 'faces'

async function readContent(
  drawn: DrawnTriangles,
  blended: boolean,
  doubleSided: boolean,
  carried: boolean,
): Promise<Content> {
  // Packed as it is cut: with its levels where it has some, once (`resourceOf`).
  const levels = refinable(drawn, blended, carried)
  const packed = packDrawn(drawn, blended, levels)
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
    levels,
    packed,
  }
}

type Reading = { version: number; read: Promise<Content | null> }

/**
 * The geometry table of a world. A mesh's triangles are read (`drawnTriangles`) once per geometry
 * version and way of reading, keyed by their content, and cut into pages only when no resource of
 * that key exists (`cutRuntimePrimitive`): two geometry objects of the same content share one set
 * of pages. A static surface is cut once, with its coarser levels, as a compiled scene's pages are:
 * its coarse roots, its finer pages streamed under the budget (`refinable`). `counts.duplicates` says how often the table folded one onto another, `counts.cuts` how
 * many cuts it made. A dynamic geometry is read by `dynamic` instead, and never hashed; one its
 * rewrites turned dynamic is read here again once it rests on `clock` (`dynamic/dynamicSettle.ts`).
 */
export function createWorldCuts(notices?: WorldNotices, clock?: Float64Array) {
  const counts = { duplicates: 0, cuts: 0 }
  const state: CutsState = {
    byKey: new Map(),
    notices,
    readings: new WeakMap(),
    drawnBy: new Map(),
    superseded: new Set(),
    counts,
    dynamic: createWorldDynamic(notices, counts, clock),
    disposed: false,
  }
  const made = (cut: Cut) => void state.byKey.set(cut.key, Promise.resolve(cut))
  return joined({
    counts,
    dynamic: state.dynamic,
    /** The resource `mesh` draws, cut if no resource of its content exists; null when it draws
     *  no triangle. The mesh is counted among its users until it leaves. */
    of: (mesh: Mesh): Promise<Cut | null> => cutOf(state, mesh, made),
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
  for (const pending of state.byKey.values())
    void pending.then((cut) => {
      if (cut) hold(state, cut, false)
    })
}

/** What a world's geometry table holds (`createWorldCuts`). */
type CutsState = {
  byKey: Map<string, Promise<Cut | null>>
  notices?: WorldNotices
  readings: WeakMap<Geometry, Map<string, Reading>>
  drawnBy: Map<Mesh, Cut>
  /** The resources the table names no more that a mesh or a session still reads, each let go at
   *  its last hold (`release`) or with the world: merged cells' their cells undid
   *  (`releaseUnnamed`). */
  superseded: Set<Cut>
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
  if (!state.superseded.delete(cut)) state.byKey.delete(cut.key)
  state.dynamic.forget(cut)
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
  { key, drawn, doubleSided }: Pick<Cut, 'key' | 'drawn' | 'doubleSided'>,
  runtime: RuntimePrimitive,
): Cut => ({
  ...{ key, drawn, runtime, doubleSided, geometry: hostGeometry(drawn) },
  ...{ users: new Set<Mesh>(), held: false },
})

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
    packed ?? packDrawn(drawn, blended, levels),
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
  return cut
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
  return content && !state.disposed ? resourceOf(state, content, fresh, mesh) : null
}
