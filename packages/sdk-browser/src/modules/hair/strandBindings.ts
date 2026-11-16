// How a kernel over a drawn view's strands binds them — their stored samples, the table of the
// fibre's scattering and their voxels —, read by the strands' own passes and by those that read a
// drawn view of them (`view/engine.ts`): bindings named, no pass, so the renderer that loads the
// door loads none of the passes that fill them.
import { computeBufferEntry } from '../../gpu/core/computeBindings.ts'
import type { HairNodes } from './compactionPass.ts'
import type { HairVoxelSet } from './voxelPass.ts'

/** The strands' nodes (the coordinates, the data, the counter) and the table of the fibre's scattering with the sampler that reads it
 *  (the binding after the table's), as a kernel of the strands' light reads them: the entries its layout starts with. */
export const strandNodeEntries = (G: {
  nodeCoord: number
  nodeData: number
  nodeCounter: number
  lut: number
}): GPUBindGroupLayoutEntry[] => [
  computeBufferEntry(G.nodeCoord, 'read-only-storage'),
  computeBufferEntry(G.nodeData, 'read-only-storage'),
  computeBufferEntry(G.nodeCounter, 'read-only-storage'),
  {
    binding: G.lut,
    visibility: GPUShaderStage.COMPUTE,
    texture: { sampleType: 'float', viewDimension: '3d' },
  },
  { binding: G.lut + 1, visibility: GPUShaderStage.COMPUTE, sampler: { type: 'filtering' } },
]

/** The samples' coordinates, data and counter as binding resources, appended to `into`: how a kernel over the stored samples names them. */
export const hairNodeResources = (nodes: HairNodes, into: GPUBindingResource[] = []) => {
  into.push({ buffer: nodes.nodeCoord }, { buffer: nodes.nodeData }, { buffer: nodes.nodeCounter })
  return into
}

/** The voxels' parameters, nodes, page index and voxels, then the strands' samples, as binding resources appended to `into`. */
export const voxelSetResources = (
  set: HairVoxelSet,
  nodes: HairNodes,
  into: GPUBindingResource[] = [],
) => {
  into.push(
    { buffer: set.paramsBuffer },
    { buffer: set.nodes },
    { buffer: set.pageIndex },
    { buffer: set.voxels },
  )
  return hairNodeResources(nodes, into)
}
