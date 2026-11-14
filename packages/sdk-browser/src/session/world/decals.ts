import { clamp } from '../../../../math/src/scalar/reals.ts'
import { firstMaterial } from '../../../../sdk-core/src/contracts/material.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { SceneDecal } from '../../../../sdk-core/src/scene/decal/contracts.ts'
import { decalBlendOf } from '../../../../sdk-core/src/world/material/decalMaterial.ts'
import { instanceWorld } from './poses/poseSeat.ts'
import { isDecalNode, isInstancedNode } from '../../scene/host/graph/kinds.ts'
import { drawnPlacements, NONE, shown } from './volumes.ts'

/** The decal calls of a session (`api/decalApi.ts`) the world writes its decal meshes through. */
type DecalApi = {
  addDecal(decal: SceneDecal): void
  setDecal(id: string, patch: Partial<Omit<SceneDecal, 'id'>>): void
  removeDecal(id: string): void
}

/** The world matrix of each placement of an instanced mesh. */
const composed = new Float64Array(16)

/** The fields of a decal `worn` gives, where it has no graph its plain ones: its colour, its
 *  opacity, its emission (`emissive` times `emissiveIntensity`) and its blend. */
export function decalFields(worn: Material) {
  const emissive = worn.emissive.toArray().map((c) => c * worn.emissiveIntensity)
  return {
    color: worn.color.toArray().map((c) => clamp(c, 0, 1)) as [number, number, number],
    opacity: clamp(worn.opacity, 0, 1),
    emissive: emissive.map((c) => Math.max(c, 0)) as [number, number, number],
    blend: decalBlendOf(worn),
    graph: worn.graph,
  }
}

/** The decals a mesh with a decal material is, one for the mesh and one for each placement of an
 *  instanced one it draws (`drawn`, `drawnPlacements`), or none while its geometry holds no
 *  vertex. */
function recordsOf(mesh: Mesh, ids: string[], drawn: readonly number[]) {
  const geometry = mesh.geometry
  const box = geometry.boundingBox ?? geometry.computeBoundingBox()
  if (box.min.x > box.max.x) return []
  mesh.updateWorldMatrix(true, false)
  const fields = decalFields(firstMaterial(mesh.material) as Material)
  const instanced = isInstancedNode(mesh)
  return ids.map((id, at) => ({
    id,
    matrix: [...(instanced ? instanceWorld(composed, mesh, drawn[at]) : mesh.matrixWorld.elements)],
    boundsMin: [box.min.x, box.min.y, box.min.z] as const,
    boundsMax: [box.max.x, box.max.y, box.max.z] as const,
    sortOrder: mesh.renderOrder,
    ...fields,
  }))
}

/**
 * Keeps a session's store of decals equal to the meshes of a scene that wear a decal material
 * (`material.deferredDecal`): each mesh that is shown is one decal, an instanced mesh one a
 * placement it draws, its box the bounds of its geometry placed by its world matrix (and its
 * placement's), laid last over another the greater its `renderOrder`. A mesh that is hidden, loses
 * its material or leaves the scene is removed, as is a placement an instanced mesh draws no more;
 * one whose decal is refused (a flat box) is said once through `refused`. `meshes` is the set the
 * world keeps (`members.decals`); the store compares what it is given with what it holds, so a
 * frame in which nothing moved changes nothing.
 */
export function createWorldDecals(
  meshes: ReadonlySet<Mesh>,
  refused: (mesh: Mesh, error: unknown) => void,
) {
  /** The identifiers each mesh holds in the store, one a placement. */
  const ids = new Map<Mesh, string[]>()
  const said = new WeakSet<Mesh>()
  let next = 1
  /** `mesh`'s decals written, the placements it draws no more removed; its identifiers kept. */
  const write = (api: DecalApi, mesh: Mesh, drawn: readonly number[]) => {
    const held = ids.get(mesh) ?? [],
      wanted = drawn.length
    // The identifiers the store holds: those held before, then those added in order.
    let stored = held.length
    const fresh = stored
    while (held.length < wanted) held.push(`world-decal-${next++}`)
    let kept = wanted
    try {
      const records = recordsOf(mesh, held.slice(0, wanted), drawn)
      records.forEach((record, at) => {
        if (at < fresh) api.setDecal(record.id, record)
        else {
          api.addDecal(record)
          stored = at + 1
        }
      })
      // A mesh that gives no record holds none: what it held is removed.
      if (!records.length) kept = 0
    } catch (error) {
      if (!said.has(mesh)) refused(mesh, error)
      said.add(mesh)
      kept = 0
    }
    for (const id of held.slice(kept, stored)) api.removeDecal(id)
    held.length = kept
    if (kept) ids.set(mesh, held)
    else ids.delete(mesh)
  }
  return {
    /** The session changed: its store starts empty. */
    reset() {
      ids.clear()
    },
    /** Writes the shown meshes into the store, removes those it holds no more. */
    sync(api: DecalApi) {
      for (const mesh of meshes)
        write(api, mesh, isDecalNode(mesh) && shown(mesh) ? drawnPlacements(mesh) : NONE)
      for (const mesh of [...ids.keys()]) if (!meshes.has(mesh)) write(api, mesh, NONE)
    },
  }
}
