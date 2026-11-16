import { pendingBuffers, type PendingGrowth } from '../../gpu/core/tableGrowth.ts'
import type { GraphRasters } from '../../materials/graph/graphRasters.ts'
import { followTessellation } from '../../modules/displacement/follow.ts'
import type { Tessellation } from '../../modules/displacement/tessellation.ts'
import type { TessellationCapacity } from '../tessellation/uniform.ts'
import { rasterListWords } from './contract.ts'

/** The passes' lists of clusters: read by the rasters and the tessellation's seeding, written by the
 *  bins, and the source of the dispatches the lists' headers name (`./contract.ts`). */
export const listsBuffer = (device: GPUDevice, capacity: number) =>
  device.createBuffer({
    label: 'Trillion3D raster cluster lists',
    size: rasterListWords(capacity) * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
  })

/** What a raster (`./raster.ts`) keeps room in: the visibility buffer a tessellation is made over,
 *  the lists and the clusters they hold room for, the tessellation. */
type Roomed = {
  work: GPUBuffer
  lists: GPUBuffer
  capacity: number
  tessellation: Tessellation | undefined
}

/** The members of the raster `r` that keep its room as its images ask: the tessellation of its
 *  displaced surfaces, made over the graph outputs `rasters` and cut at the view's plane with
 *  `clipping`, and the lists of its passes, grown. */
export function rasterRoom(r: Roomed, rasters: GraphRasters, clipping: boolean) {
  const { work } = r
  return {
    /** Keeps the tessellation of the displaced surfaces as `asked` says — its capacity, none where
     *  the image tessellates nothing: made, its pipelines asked off the frame, made again when the
     *  capacity moved, given back when none. */
    followTessellation: (device: GPUDevice, asked: TessellationCapacity | undefined) =>
      followTessellation(r, device, work, () => r.lists, asked, clipping, rasters),
    /** Lists for `capacity` clusters, made now and put in place by `commit`: what the next image
     *  reads, the groups naming them made again (`createRasterBindings`). */
    growLists(device: GPUDevice, capacity: number): PendingGrowth {
      const made = listsBuffer(device, capacity)
      return pendingBuffers(device, [made], () => {
        const old = r.lists
        r.lists = made
        r.capacity = capacity
        return [old]
      })
    },
  }
}
