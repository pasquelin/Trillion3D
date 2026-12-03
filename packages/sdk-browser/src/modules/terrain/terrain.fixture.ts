import { terrainGrid } from './grid.ts'
import { terrainSamples, type TerrainSamples } from './samples.ts'

/** A height a sample of `(i, j)` stands at: hills of a few metres, distinct at every sample. */
export const hills = (i: number, j: number) =>
  3 * Math.sin(i * 0.37) * Math.cos(j * 0.23) + 0.01 * ((i * 7 + j * 13) % 11)

/** Samples of a terrain of `components` of `grain` quads, `quad` metres a quad, at `height`. */
export function samplesOf(
  components: [number, number],
  grain = 16,
  quad = 1,
  height: (i: number, j: number) => number = hills,
): TerrainSamples {
  const grid = terrainGrid(components, grain, quad)
  const heights = new Float32Array(grid.samplesX * grid.samplesZ)
  for (let j = 0; j < grid.samplesZ; j++)
    for (let i = 0; i < grid.samplesX; i++) heights[j * grid.samplesX + i] = height(i, j)
  return terrainSamples(grid, heights)
}

/** The vertices of `positions` on side `side` of a component whose first sample lies at `(x, z)`
 *  metres and whose side is `size` metres: on its low z, high x, high z or low x line. */
export function sideVertices(
  positions: Float32Array,
  side: number,
  [x, z]: readonly [number, number],
  size: number,
) {
  const [axis, at] = [
    [2, z],
    [0, x + size],
    [2, z + size],
    [0, x],
  ][side]
  const out: number[] = []
  for (let v = 0; v < positions.length / 3; v++) if (positions[3 * v + axis] === at) out.push(v)
  return out
}

/** The positions of `lists` as keys `x,y,z`, bit for bit. */
export const positionKeys = (positions: Float32Array, vertices: Iterable<number>) =>
  [...vertices].map((v) => `${positions[3 * v]},${positions[3 * v + 1]},${positions[3 * v + 2]}`)
