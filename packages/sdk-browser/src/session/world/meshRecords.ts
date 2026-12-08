import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { shownPlacements } from '../../../../sdk-core/src/world/object/instancedMesh.ts'
import { isInstancedNode } from '../../scene/host/graph/kinds.ts'
import { instanceWorld } from './poses/poseSeat.ts'
import type { PageInstancedMesh } from '../../geometry/pages/pageMesh.ts'

/** Whether `node` and every node above it is visible: an object of a hidden branch is not in the
 *  volume, nor projected as a decal. */
export function shown(node: Object3D | null): boolean {
  for (let at = node; at; at = at.parent) if (!at.visible) return false
  return true
}

/** No placement drawn: a mesh that is no record of the store. */
const NONE: readonly number[] = []
/** The one placement a mesh that is not instanced draws: its own. */
const OWN: readonly number[] = [0]

/** The placements `mesh` draws, each a record, in order: the mesh's own, or an instanced mesh's
 *  among its first `count` that are shown (`getVisibleAt`). */
const drawnPlacements = (mesh: Mesh): readonly number[] =>
  isInstancedNode(mesh) ? shownPlacements(mesh) : OWN

/** The world matrix of each placement of an instanced mesh, held between them
 *  (`placementMatrix`). */
const composed = new Float64Array(16)

/** The box of `mesh`'s geometry, its world matrix brought up to date, or null while its geometry
 *  holds no vertex: a mesh that is no record. */
export function geometryBox(mesh: Mesh) {
  const geometry = mesh.geometry
  const box = geometry.boundingBox ?? geometry.computeBoundingBox()
  if (box.min.x > box.max.x) return null
  mesh.updateWorldMatrix(true, false)
  return box
}

/** The world matrix of `mesh`'s record drawing `placement`, a list of its own: the placement's of
 *  `instanced`, the mesh when it is an instanced one (`instanceWorld`), else the mesh's. */
export function placementMatrix(
  mesh: Mesh,
  instanced: PageInstancedMesh | null,
  placement: number,
) {
  return [
    ...(instanced ? instanceWorld(composed, instanced, placement) : mesh.matrixWorld.elements),
  ]
}

/** A corner of a record's box, as the store takes it. */
export const cornerOf = (v: { readonly x: number; readonly y: number; readonly z: number }) =>
  [v.x, v.y, v.z] as const

/** Says a mesh refused, once (`createMeshRecords`). */
export type MeshRefusal = (mesh: Mesh, error: unknown) => void

/** A kind of record a session's store holds for the meshes that wear its material. */
type MeshRecordKind<Api, R extends { readonly id: string }> = {
  /** The identifiers' prefix, a count after it. */
  prefix: string
  /** Whether a mesh of the set wears the kind's material. */
  wears: (mesh: Mesh) => boolean
  /** The records `mesh` is, one an identifier of `ids` and a placement of `drawn`, or none. */
  recordsOf: (mesh: Mesh, ids: string[], drawn: readonly number[], report: MeshRefusal) => R[]
  add: (api: Api, record: R) => void
  set: (api: Api, record: R) => void
  remove: (api: Api, id: string) => void
  /** Whether a throw of `recordsOf` or of the store's calls refuses the mesh — said once, what it
   *  stored removed — rather than leaving the frame. */
  refusesThrows: boolean
}

/** A synchroniser's own: its kind, the identifiers each mesh holds in the store (one a placement), the meshes already said
 *  refused, the next identifier's count, and its report of a refusal, made once. */
interface MeshRecords<Api, R extends { readonly id: string }> {
  readonly kind: MeshRecordKind<Api, R>
  readonly refused: MeshRefusal
  readonly ids: Map<Mesh, string[]>
  readonly said: WeakSet<Mesh>
  next: number
  readonly report: MeshRefusal
}

/** Says `mesh` refused through `r.refused`, once: marked said before the call, so a report that throws is still made once. */
function reportOnce<Api, R extends { readonly id: string }>(
  r: MeshRecords<Api, R>,
  mesh: Mesh,
  error: unknown,
) {
  if (r.said.has(mesh)) return
  r.said.add(mesh)
  r.refused(mesh, error)
}

/** The identifiers of `held` from `kept` to `stored` removed from the store, every one though one throws (an identifier the host
 *  removed itself), then forgotten; the first throw then refuses the mesh or leaves the frame, as the kind says. */
function removeDropped<Api, R extends { readonly id: string }>(
  r: MeshRecords<Api, R>,
  api: Api,
  mesh: Mesh,
  held: string[],
  kept: number,
  stored: number,
) {
  let failed = false,
    first: unknown
  for (let at = kept; at < stored; at++)
    try {
      r.kind.remove(api, held[at]!)
    } catch (error) {
      if (!failed) first = error
      failed = true
    }
  held.length = kept
  if (!failed) return
  if (!r.kind.refusesThrows) throw first
  r.report(mesh, first)
}

/** `mesh`'s records written, the placements it draws no more removed; its identifiers kept. */
function writeRecords<Api, R extends { readonly id: string }>(
  r: MeshRecords<Api, R>,
  api: Api,
  mesh: Mesh,
  drawn: readonly number[],
) {
  const { kind, ids } = r
  const held = ids.get(mesh) ?? [],
    wanted = drawn.length
  // The identifiers the store holds: those held before, then those added in order.
  let stored = held.length
  const fresh = stored
  while (held.length < wanted) held.push(`${kind.prefix}${r.next++}`)
  let kept = 0
  try {
    const records = kind.recordsOf(mesh, held.slice(0, wanted), drawn, r.report)
    // A mesh that gives no record holds none: what it held is removed.
    if (records.length) kept = wanted
    records.forEach((record, at) => {
      if (at < fresh) kind.set(api, record)
      else {
        kind.add(api, record)
        stored = at + 1
      }
    })
  } catch (error) {
    // A throw that leaves the frame keeps what the store holds, the identifiers it never added forgotten.
    if (!kind.refusesThrows) {
      kept = stored
      throw error
    }
    kept = 0
    r.report(mesh, error)
  } finally {
    // The mesh's identifiers set first, then those of the placements drawn no more removed from the store.
    if (kept) ids.set(mesh, held)
    else ids.delete(mesh)
    removeDropped(r, api, mesh, held, kept, stored)
  }
}

/**
 * Keeps a session's store equal to the meshes of `meshes` that wear the material of `kind`: each
 * mesh that is shown is one record, an instanced mesh one a placement it draws
 * (`drawnPlacements`). A mesh that is hidden, loses its material or leaves the set is removed, as
 * is a placement an instanced mesh draws no more; a mesh refused is said once through `refused`.
 * The store compares what it is given with what it holds, so a frame in which nothing moved
 * changes nothing.
 */
export function createMeshRecords<Api, R extends { readonly id: string }>(
  meshes: ReadonlySet<Mesh>,
  refused: MeshRefusal,
  kind: MeshRecordKind<Api, R>,
) {
  const r: MeshRecords<Api, R> = {
    kind,
    refused,
    ids: new Map(),
    said: new WeakSet(),
    next: 1,
    report: (mesh, error) => reportOnce(r, mesh, error),
  }
  const { ids } = r
  return {
    /** The session changed: its store starts empty. */
    reset() {
      ids.clear()
    },
    /** Writes the shown meshes into the store, removes those it holds no more. */
    sync(api: Api) {
      for (const mesh of meshes)
        writeRecords(r, api, mesh, kind.wears(mesh) && shown(mesh) ? drawnPlacements(mesh) : NONE)
      for (const mesh of [...ids.keys()]) if (!meshes.has(mesh)) writeRecords(r, api, mesh, NONE)
    },
  }
}
