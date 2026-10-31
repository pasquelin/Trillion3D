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
import type { WorldNotices } from '../../diagnostic/world/worldNotices.ts'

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
 * meshes equal on these draw the same pages, whatever else they wear — the waves that carry one
 * (`mesh.waves`) included, which move its vertices after the cut.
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
  const key = [mesh.primitive, blended, doubleSided, ...Object.values(options)].join('|')
  return { key, options, blended, doubleSided }
}

/** Drawn triangles, packed once (`packDrawn`): the digest of that buffer is their content key,
 *  and the buffer itself is what the cut is handed — then yielded, and dropped here. */
type Content = {
  key: string
  drawn: DrawnTriangles
  blended: boolean
  doubleSided: boolean
  packed: ArrayBuffer | null
}

async function readContent(
  drawn: DrawnTriangles,
  blended: boolean,
  doubleSided: boolean,
): Promise<Content> {
  const packed = packDrawn(drawn, blended, false)
  // A kind that is not faces shares no resource with the same bytes read as faces.
  const kind = drawnKind(drawn)
  return {
    key:
      (doubleSided ? '2:' : '') + (kind === 'faces' ? '' : `${kind}:`) + (await sha256Hex(packed)),
    drawn,
    blended,
    doubleSided,
    packed,
  }
}

type Reading = { version: number; read: Promise<Content | null> }

/**
 * The geometry table of a world. A mesh's triangles are read (`drawnTriangles`) once per geometry
 * version and way of reading, keyed by their content, and cut into pages only when no resource of
 * that key exists (`cutRuntimePrimitive`): two geometry objects of the same content share one set
 * of pages; `counts.duplicates` says how often the table folded one onto another, `counts.cuts` how
 * many cuts it made. A dynamic geometry is read by `dynamic` instead, and never hashed.
 */
export function createWorldCuts(notices?: WorldNotices) {
  const counts = { duplicates: 0, cuts: 0 }
  const state: CutsState = {
    byKey: new Map(),
    readings: new WeakMap(),
    drawnBy: new Map(),
    superseded: new Set(),
    pending: Promise.resolve(),
    counts,
    dynamic: createWorldDynamic(notices, counts),
  }
  const made = (cut: Cut) => void state.byKey.set(cut.key, Promise.resolve(cut))
  return {
    counts,
    dynamic: state.dynamic,
    /** The resource `mesh` draws, cut if no resource of its content exists; null when it draws
     *  no triangle. The mesh is counted among its users until it leaves. */
    of: (mesh: Mesh): Promise<Cut | null> => cutOf(state, mesh, made),
    /** The mesh no longer draws: its resource loses a user. */
    leave: (mesh: Mesh) => leave(state, mesh),
    /** Settles once the refinements asked so far are done (`refine`). */
    refined: () => state.pending,
    /** A session reads `cut`'s pages, or no longer does. */
    hold: (cut: Cut, held: boolean) => hold(state, cut, held),
    dispose() {
      for (const mesh of [...state.drawnBy.keys()]) leave(state, mesh)
      for (const cut of [...state.superseded]) hold(state, cut, false)
      for (const pending of state.byKey.values())
        void pending.then((cut) => {
          if (cut) hold(state, cut, false)
        })
    },
  }
}

/** What a world's geometry table holds (`createWorldCuts`). */
type CutsState = {
  byKey: Map<string, Promise<Cut | null>>
  readings: WeakMap<Geometry, Map<string, Reading>>
  drawnBy: Map<Mesh, Cut>
  /** The resources their refinements replaced that a mesh or a session still reads. */
  superseded: Set<Cut>
  /** The refinements, one after another (`refine`, `behind`). */
  pending: Promise<unknown>
  counts: { duplicates: number; cuts: number }
  dynamic: ReturnType<typeof createWorldDynamic>
}

function release(state: CutsState, cut: Cut) {
  if (cut.users.size || cut.held) return
  cut.runtime.urls.forEach((url) => URL.revokeObjectURL(url))
  cut.geometry.dispose()
  if (!state.superseded.delete(cut)) state.byKey.delete(cut.content ?? cut.key)
  state.dynamic.forget(cut)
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

/** The resource of `content` on the pages of `runtime`, no mesh drawing it yet. */
const resource = (
  { key, drawn, doubleSided }: Pick<Cut, 'key' | 'drawn' | 'doubleSided'>,
  runtime: RuntimePrimitive,
): Cut => ({
  ...{ key, drawn, runtime, doubleSided, geometry: hostGeometry(drawn) },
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
 * told its content changed, which seats it on the refined pages as a written geometry is. A
 * resource released meanwhile, or a cut that built no level, keeps the first.
 */
function refine(state: CutsState, first: Cut, pending: Promise<Cut | null>) {
  const current = () => state.byKey.get(first.key) === pending
  void behind(state, async () => {
    if (!current()) return
    const runtime = await cutRuntimePrimitive(packDrawn(first.drawn, false, true), first.drawn)
    if (!current() || !runtime.primitive.structure?.groups.length)
      return runtime.urls.forEach((url) => URL.revokeObjectURL(url))
    const { rayTracing } = first.runtime.primitive
    if (rayTracing) runtime.primitive.rayTracing = rayTracing
    const refined = resource({ ...first, key: `${first.key}/levels` }, runtime)
    state.superseded.add(first)
    state.byKey.set(first.key, Promise.resolve({ ...refined, content: first.key }))
    for (const mesh of first.users) mesh._link?.content(mesh)
    release(state, first)
  }).catch(() => {}) // a refinement that fails keeps the first
}

/** The resource of a content, cut when the table holds none; a geometry object that is not
 *  the first to bring this content is counted as folded. */
function resourceOf(state: CutsState, content: Content, fresh: boolean) {
  const { byKey, counts } = state
  const { key, drawn, blended, doubleSided } = content,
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
    (runtime) => resource({ key, drawn, doubleSided }, runtime),
    // A failed cut leaves no trace: the next mesh with this content tries again.
    () => {
      if (byKey.get(key) === cut) byKey.delete(key)
      return null
    },
  )
  byKey.set(key, cut)
  if (refinable(drawn, blended)) void cut.then((first) => first && refine(state, first, cut))
  return cut
}

/** `mesh` draws `cut`, or nothing: it leaves the resource it drew before. */
function wear(state: CutsState, mesh: Mesh, cut: Cut | null) {
  if (state.drawnBy.get(mesh) !== cut) leave(state, mesh)
  cut?.users.add(mesh)
  if (cut) state.drawnBy.set(mesh, cut)
  return cut
}

/** The resource `mesh` draws (`createWorldCuts.of`); `made` hears each dynamic one made. */
async function cutOf(state: CutsState, mesh: Mesh, made: (cut: Cut) => void) {
  const { dynamic, readings } = state
  const { key: way, options, blended, doubleSided } = readingOf(mesh)
  if (dynamic.wants(mesh))
    return wear(state, mesh, await dynamic.of(mesh, way, options, blended, made))
  const ways = readings.get(mesh.geometry) ?? new Map<string, Reading>()
  readings.set(mesh.geometry, ways)
  let reading = ways.get(way)
  const fresh = !reading || reading.version !== mesh.geometry.version
  if (fresh) {
    const drawn = drawnTriangles(mesh.geometry, mesh.primitive, options)
    const read = drawn ? readContent(drawn, blended, doubleSided) : Promise.resolve(null)
    reading = { version: mesh.geometry.version, read }
    ways.set(way, reading)
    // A read that failed (no digest on this origin) is forgotten: the next asks again.
    read.catch(() => ways.get(way)?.read === read && ways.delete(way))
  }
  const content = await reading!.read
  return wear(state, mesh, content ? await resourceOf(state, content, fresh) : null)
}
