import type { FogGroups } from './passes.ts'
import type { FogVolumeResources } from './resources.ts'
import type { VoxelBuffers, VoxelGraphMaps } from './voxelGpu.ts'
import type { VoxelGraphPass } from './voxelPasses.ts'

/** The record a volume's images write their graphs' voxelisation into (`graphPass`), made once
 *  with the volume over its groups. */
export const newGraphPass = (groups: FogGroups): VoxelGraphPass => ({
  program: undefined as unknown as VoxelGraphPass['program'],
  groups: groups.voxelizeGraph,
  values: undefined as unknown as GPUBuffer,
  atlas: undefined,
})

/** The voxelisation of the graphs the objects of this image wear, written into `into`: its program
 *  asked of the set (the plain voxelisation serves until it is compiled), with the buffer of their
 *  values and, where one reads a texture, the colour atlas; none where they wear none, or the atlas
 *  is not there. */
export function graphPass(
  voxel: VoxelBuffers,
  resources: FogVolumeResources,
  into: VoxelGraphPass,
  maps?: VoxelGraphMaps,
): VoxelGraphPass | undefined {
  const set = voxel.graphs
  if (!set) return undefined
  const atlas = set.textured ? maps?.atlas() : undefined
  if (set.textured && !atlas) return undefined
  into.program = resources.graphVoxelize(set)
  into.values = voxel.graphValues
  into.atlas = atlas
  return into
}
