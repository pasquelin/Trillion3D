import { length3 } from '../../../../math/src/vector/vector.ts'
import {
  clipmapResolution,
  minMeshRadius,
  WORLD_FIELD_CULL_GRID_FACTOR as CELL_PAGES,
} from '../../../../sdk-core/src/lighting/worldField.ts'
import type { WorldFieldSettings } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { placedRadius } from './objectRecords.ts'
import type { TrackedObject } from './objectTable.ts'
import { holdBox, MAX_PARTIAL_REGIONS, reaches, type Placed } from './regionBounds.ts'

/**
 * WHERE A CLIPMAP COMPOSITES AGAIN THE COPIES OF THE MESHES THAT TOOK A MIP, in cells of the world as large as those of its culling
 * grid (`cullWgsl.ts`): a copy marks those it reaches, and a frame composites a few of the marked, the nearest first, each once however many copies
 * marked it. So the arrival of a mip costs an image a few cells, whatever the number of copies. A clipmap holds only the copies
 * larger than its smallest mesh (`minMeshRadius`): the others mark nothing in it.
 */

/** The cells a frame composites again, at most, in all the clipmaps. */
export const MOST_CELLS = 8

/** A cell is held by the low bits of its place along each axis, more cells than a clipmap reaches: it reaches one of that place. */
const BITS = 6
const WRAP = (1 << BITS) - 1

const cellOf = ({ pageSize }: Placed) => CELL_PAGES * pageSize

/** What marks in `cells` the cells of the clipmap at `where` that a copy whose mesh took a mip reaches, where the clipmap holds the
 *  copy. A clipmap that takes the copy later composites it from the mips held then. */
export function cellMarker(cells: Set<number>, settings: WorldFieldSettings, where: Placed) {
  const { min, max, influence, extent } = where
  const box = [...min, ...max]
  const voxel = (2 * extent) / clipmapResolution(settings)
  // As the GPU compares them.
  const smallest = Math.fround(minMeshRadius(settings, voxel))
  const size = cellOf(where)
  // A page is read half a voxel wider than it is.
  const grow = influence + voxel
  const first = (copy: Float64Array, k: number) =>
    Math.floor(Math.max(copy[k] - grow, min[k]) / size)
  const last = (copy: Float64Array, k: number) =>
    Math.floor(Math.min(copy[3 + k] + grow, max[k]) / size)
  return ({ box: copy, root }: TrackedObject) => {
    if (placedRadius(copy, root.placement) <= smallest || !reaches(copy, 0, box, influence)) return
    for (let z = first(copy, 2); z <= last(copy, 2); z++)
      for (let y = first(copy, 1); y <= last(copy, 1); y++)
        for (let x = first(copy, 0); x <= last(copy, 0); x++)
          cells.add(((((z & WRAP) << BITS) | (y & WRAP)) << BITS) | (x & WRAP))
  }
}

/** Takes at most `most` of the marked `cells` of the clipmap at `where`, the nearest to its centre first: the light by the camera
 *  waits for none of the others. Their regions are added to `held`; how many are left to take of `most`. */
export function takeCells(cells: Set<number>, where: Placed, held: number[], most: number) {
  if (!most || !cells.size) return most
  const size = cellOf(where)
  // The influence range grows a region: drawn in by more than it, the cell's names its own pages alone.
  const inset = (where.influence * 5) / 4
  const placed = Array.from(cells, (cell) => {
    const low = where.min.map((min, k) => {
      const first = Math.floor(min / size)
      return (first + (((cell >> (k * BITS)) - first) & WRAP)) * size
    })
    const [x, y, z] = low.map((at, k) => at + size / 2 - where.snapped[k])
    return { cell, low, apart: length3(x, y, z) }
  })
  const taken = placed.sort((a, b) => a.apart - b.apart).slice(0, most)
  for (const { cell, low } of taken) {
    cells.delete(cell)
    const box = [...low.map((at) => at + inset), ...low.map((at) => at + size - inset)]
    holdBox(held, MAX_PARTIAL_REGIONS, box, 0)
  }
  return most - taken.length
}
