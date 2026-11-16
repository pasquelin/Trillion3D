import { distanceFieldDirections } from './distanceFieldSamples.ts'
import { echoOfBits, type VoxelJob, type VoxelKernel } from './distanceFieldGpu.ts'
import { cellOf, frameOf, gridOf, reached, volumeOf } from './distanceFieldGrid.ts'
import { sceneOf, signedDistance } from './distanceFieldScene.ts'
import { DISTANCE_FIELD_KERNEL_ECHO_SHIFT } from './distanceFieldKernel.ts'
import type { Plan } from './distanceFieldPlan.ts'

/** The scene, grid, rays and bricks a build of `mesh` measures, as `buildDistanceField` makes them. */
export function kernelPlanOf(
  mesh: { positions: number[]; indices: number[] },
  doubleSided = false,
) {
  const scene = sceneOf(mesh.positions, mesh.indices, doubleSided, false)!
  const grid = gridOf(
    scene.low,
    scene.high,
    {
      distanceFieldScale: 1,
      distanceFieldTwoSided: false,
      distanceFieldDensity: 0.4,
      distanceFieldMaxResolution: 128,
    },
    scene.mostlyTwoSided,
  )
  const directions = Float64Array.from(distanceFieldDirections().flat())
  const touched = grid.mips.flatMap((mip, index) =>
    Array.from({ length: mip.bricks[0] * mip.bricks[1] * mip.bricks[2] }, (_, rank) => ({
      mip: index,
      rank,
    })).filter(({ rank }) => reached(scene, mip, frameOf(mip, cellOf(rank, mip.bricks)))),
  )
  return { scene, grid, directions, touched }
}

/** What a voxel's two words become: `spoil` may drop or mislabel a voxel. */
type Spoil = (at: number, value: [number, number]) => [number, number]

/** A kernel that measures as the device does `mesh`'s voxels, from the points it is sent (`planKernel`); `spoil` may drop or mislabel a
 *  voxel. */
export const stubKernel = (
  mesh: { positions: number[]; indices: number[] },
  spoil?: Spoil,
  doubleSided = false,
) => planKernel(kernelPlanOf(mesh, doubleSided), spoil)

/** A kernel that measures as the device does the voxels of the build `plan` names, from the points it is sent: the distance in double
 *  precision at the point rounded to single, the echo of the point it read; `spoil` may drop or mislabel a voxel. */
export function planKernel(
  { scene, grid, directions }: Plan,
  spoil: Spoil = (_, value) => value,
): VoxelKernel {
  const origin = [0, 1, 2].map((k) => 0.5 * (scene.low[k] + scene.high[k]))
  const volumes = grid.mips.map((mip) => Float64Array.from(volumeOf(mip).flat()))
  return async (job: VoxelJob, land) => {
    const run = 700
    for (let first = 0; first < job.count; first += run) {
      const count = Math.min(run, job.count - first)
      const items = job.points.subarray(4 * first, 4 * (first + count))
      const bits = new Uint32Array(items.buffer, items.byteOffset, items.length)
      const results = new Uint32Array(2 * count)
      const view = new Float32Array(results.buffer)
      for (let k = 0; k < count; k++) {
        const mip = items[4 * k + 3]
        const p = [0, 1, 2].map((a) => items[4 * k + a] + origin[a]) as [number, number, number]
        const distance = signedDistance(
          scene,
          p,
          grid.mips[mip].traceDistance,
          directions,
          volumes[mip],
        )
        view[2 * k] = distance
        results[2 * k + 1] = (echoOfBits(bits, 4 * k) << DISTANCE_FIELD_KERNEL_ECHO_SHIFT) >>> 0
        const [d, s] = spoil(first + k, [results[2 * k], results[2 * k + 1]])
        results[2 * k] = d
        results[2 * k + 1] = s
      }
      land(first, results)
      await Promise.resolve()
    }
  }
}
