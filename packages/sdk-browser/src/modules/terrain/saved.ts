import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { jsonCopy } from '../../../../sdk-core/src/runtime/jsonCopy.ts'
import type { SavedTerrain } from '../../session/saved/format.ts'
import { terrainRefusal } from './grid.ts'
import { checkedPhysicalMaterial } from './layers.ts'
import { levelLists } from './levelMesh.ts'
import type { TerrainState } from './state.ts'

/**
 * A TERRAIN IN A SAVED SCENE OR AN EXPORT: saved as what makes it again — its options and what was
 * written into it (`SavedTerrain`) —, never as the meshes, keepers and collision it makes for
 * itself, as Unreal saves a landscape's heightmap and weightmaps and builds its render data again.
 * Exported, each present component is written at its finest level, as Unreal's glTF exporter
 * writes each landscape component at the landscape's export level, 0 by default
 * (`FGLTFDelayedLandscapeTask`, `ALandscapeProxy::ExportLOD`).
 */

/** The saved form of the terrain `state` holds, its material itself. */
export function savedTerrain(state: TerrainState): Omit<SavedTerrain, 'material'> & {
  material: Material
} {
  const { data, loadingRange, collision } = state,
    { grid } = data
  const absent = Array.from(data.present).flatMap((present, rank) => (present ? [] : [rank]))
  const own = data.componentMaterials
  return {
    components: [grid.componentsX, grid.componentsZ],
    grain: grid.grain,
    quad: grid.quad,
    heights: Array.from(data.heights),
    ...(data.offsets ? { offsets: Array.from(data.offsets) } : {}),
    ...(data.holeCount ? { holes: Array.from(data.holes) } : {}),
    ...(absent.length ? { absent } : {}),
    layers: jsonCopy([...data.layers]),
    ...(data.layers.length ? { weights: Array.from(data.weights) } : {}),
    ...(data.physicalMaterial ? { physicalMaterial: { ...data.physicalMaterial } } : {}),
    ...(own.some(Boolean) ? { componentMaterials: own.map((m) => (m ? { ...m } : null)) } : {}),
    ...(loadingRange === Infinity ? {} : { loadingRange }),
    ...(collision ? {} : { collision: false as const }),
    material: state.material,
  }
}

/** `list`, or a refusal when it is not `length` long: a saved terrain of another shape. */
function sized(list: readonly number[] | undefined, length: number, what: string) {
  if (list && list.length !== length)
    throw terrainRefusal(`a saved terrain's ${what}: ${length} values expected`, {
      length: list.length,
    })
  return list
}

/**
 * What was written into the terrain `saved` describes written again into `state`, which holds no
 * component yet: its offsets, holes, absent components, weights and components' physical
 * materials, each list of the terrain's own length or refused (`INVALID_TERRAIN`).
 */
export function writeSaved(state: TerrainState, saved: SavedTerrain) {
  const { data } = state,
    { samplesX, samplesZ, componentsX, componentsZ } = data.grid
  const offsets = sized(saved.offsets, 2 * samplesX * samplesZ, 'offsets'),
    holes = sized(saved.holes, (samplesX - 1) * (samplesZ - 1), 'holes'),
    weights = sized(saved.weights, data.weights.length, 'weights'),
    own = saved.componentMaterials
  if (offsets) data.offsets = Float32Array.from(offsets)
  if (holes) {
    for (let at = 0; at < holes.length; at++) data.holes[at] = holes[at] ? 1 : 0
    data.holeCount = data.holes.reduce((sum, hole) => sum + hole, 0)
  }
  if (weights) data.weights.set(weights)
  for (const rank of saved.absent ?? []) {
    if (!(Number.isInteger(rank) && rank >= 0 && rank < componentsX * componentsZ))
      throw terrainRefusal(`a saved terrain has no component of rank ${rank}`, { rank })
    data.present[rank] = 0
  }
  if (own && own.length !== componentsX * componentsZ)
    throw terrainRefusal("a saved terrain's componentMaterials: one a component expected")
  own?.forEach(
    (m, rank) => (data.componentMaterials[rank] = checkedPhysicalMaterial(m ?? undefined)),
  )
}

/** Each present component of `state` at its finest level, a mesh of its own wearing the terrain's
 *  material: what an export writes of the terrain. */
export function exportMeshes(state: TerrainState) {
  const { data } = state,
    { componentsX, componentsZ } = data.grid
  const meshes: Mesh[] = []
  for (let z = 0, rank = 0; z < componentsZ; z++)
    for (let x = 0; x < componentsX; x++, rank++) {
      if (!data.present[rank]) continue
      const lists = levelLists(data, x, z, 0),
        geometry = new Geometry()
      geometry.setAttribute('position', new BufferAttribute(lists.positions, 3))
      geometry.setAttribute('normal', new BufferAttribute(lists.normals, 3))
      geometry.setAttribute('uv', new BufferAttribute(lists.uvs, 2))
      geometry.setIndex(new BufferAttribute(lists.indices, 1))
      const mesh = new Mesh(geometry, state.material)
      mesh.name = `terrain component ${x},${z}`
      meshes.push(mesh)
    }
  return meshes
}
