import { firstMaterial } from '../../../../sdk-core/src/contracts/material.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { SceneFogVolume } from '../../../../sdk-core/src/scene/volume/contracts.ts'
import { instanceWorld } from './poses/poseSeat.ts'
import { isInstancedNode, isVolumeNode } from '../../scene/host/graph/kinds.ts'
import { createMeshRecords, type MeshRefusal } from './meshRecords.ts'

/** The fog volume calls of a session (`api/fogVolumeApi.ts`) the world writes its objects through. */
type VolumeApi = {
  addFogVolume(volume: SceneFogVolume): void
  setFogVolume(id: string, patch: Partial<Omit<SceneFogVolume, 'id'>>): void
  removeFogVolume(id: string): void
}

/** The world matrix of each placement of an instanced mesh, `scratch` held between them. */
const composed = new Float64Array(16)

/** The records a mesh with a volume material is, one for the mesh and one for each placement of an
 *  instanced one it draws (`drawn`, `drawnPlacements` of `meshRecords.ts`), or none while its geometry holds no vertex
 *  or its material gives an output out of its range — said once through `refused`. */
function recordsOf(mesh: Mesh, ids: string[], drawn: readonly number[], refused: MeshRefusal) {
  const geometry = mesh.geometry
  const box = geometry.boundingBox ?? geometry.computeBoundingBox()
  if (box.min.x > box.max.x) return []
  mesh.updateWorldMatrix(true, false)
  try {
    const worn = firstMaterial(mesh.material) as Material
    const material = worn.volumeOutputs()
    const instanced = isInstancedNode(mesh)
    return ids.map((id, at) => {
      let matrix = mesh.matrixWorld.elements
      if (instanced) {
        matrix = instanceWorld(composed, mesh, drawn[at])
      }
      return {
        id,
        shape: 'box' as const,
        matrix: [...matrix],
        boundsMin: [box.min.x, box.min.y, box.min.z] as const,
        boundsMax: [box.max.x, box.max.y, box.max.z] as const,
        material,
        graph: worn.graph,
      }
    })
  } catch (error) {
    refused(mesh, error)
    return []
  }
}

/**
 * Keeps a session's store of the objects voxelised into the fog's volume equal to the meshes of a
 * scene that wear a volume material (`material.volume`): each mesh that is shown is one object, an
 * instanced mesh one object a placement it draws (`drawnPlacements` of `meshRecords.ts`), its box the bounds of its
 * geometry placed by its world matrix (and its placement's), its material the outputs of its
 * material. A mesh that is hidden, loses its material or leaves the scene is removed, and so is a
 * placement an instanced mesh draws no more. `meshes` is the set the world keeps
 * (`members.volumes`); the store compares what it is given with what it holds, so a frame in which
 * nothing moved changes nothing. A record the store refuses throws out of the frame.
 */
export function createWorldVolumes(meshes: ReadonlySet<Mesh>, refused: MeshRefusal) {
  return createMeshRecords<VolumeApi, ReturnType<typeof recordsOf>[number]>(meshes, refused, {
    prefix: 'world-fog-volume-',
    wears: isVolumeNode,
    recordsOf,
    add: (api, record) => api.addFogVolume(record),
    set: (api, record) => api.setFogVolume(record.id, record),
    remove: (api, id) => api.removeFogVolume(id),
    refusesThrows: false,
  })
}
