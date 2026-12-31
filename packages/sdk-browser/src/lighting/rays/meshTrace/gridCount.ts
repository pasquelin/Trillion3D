import { createGpuPeriodicReadback } from '../../../gpu/core/periodicReadback.ts'

/** What a grid's lists left out, said once their count is read back; none while every mesh had its place. */
export interface GridShort {
  short?: string
}

/**
 * THE ENTRIES A GRID'S SCATTER WAS ASKED, read back one image in fifteen, never waited for. The scatter counts each mesh a cell
 * is reached by and drops those past the lists' room (`MESH_GRID_SCATTER_WGSL`): a mesh is then missing from some of its cells,
 * and `held` keeps the words that say so, for the stage to tell the session (`mesh-trace-short`).
 */
export function gridCountReader(device: GPUDevice, held: GridShort, room: number) {
  let images = 0
  const reader = createGpuPeriodicReadback(
    device,
    { label: 'Trillion3D mesh field trace count', bytes: 4 },
    (mapped) => {
      const [asked] = new Uint32Array(mapped, 0, 1)
      if (asked > room)
        held.short ??= `The meshes' fields trace has room for ${room} meshes in its cells and an image asked ${asked}: the rays miss the others where the lists end. Raise meshFieldTraceAverageCulledCount`
    },
  )
  return {
    /** Copies the count of the image `encoder` draws, where a sample is due. */
    sample(encoder: GPUCommandEncoder, count: GPUBuffer) {
      const image = images++
      if (!reader.due(image)) return
      reader.sampled(image)
      reader.copy(encoder, count, 0, 4)
    },
    submitted: reader.submitted,
    dispose: reader.dispose,
  }
}
