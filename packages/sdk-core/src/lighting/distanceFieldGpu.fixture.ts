import { distanceFieldDirections } from './distanceFieldSamples.ts'
import type { VoxelJob, VoxelKernel } from './distanceFieldGpu.ts'
import { cellOf, frameOf, gridOf, reached } from './distanceFieldGrid.ts'
import { sceneOf } from './distanceFieldScene.ts'
import type { Plan } from './distanceFieldPlan.ts'
import { kernelField } from './distanceFieldVoxel.fixture.ts'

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

/** A kernel that measures as the device does the voxels of a build of the scene `plan` holds, from the scene words and points it is
 *  sent: every step of the kernel's in single precision — the rays, their doubts, the sign, the echo of the point it read —, the nearest
 *  triangle's distance in double precision at that point (`kernelField`); `spoil` may drop or mislabel a voxel. */
export function planKernel(
  { scene }: Pick<Plan, 'scene'>,
  spoil: Spoil = (_, value) => value,
): VoxelKernel {
  return async (job: VoxelJob, land) => {
    const field = kernelField(job.words, scene)
    const run = 700
    for (let first = 0; first < job.count; first += run) {
      const count = Math.min(run, job.count - first)
      const results = new Uint32Array(2 * count)
      field(job.points.subarray(4 * first, 4 * (first + count)), results)
      for (let k = 0; k < count; k++) {
        const [d, s] = spoil(first + k, [results[2 * k], results[2 * k + 1]])
        results[2 * k] = d
        results[2 * k + 1] = s
      }
      land(first, results)
      await Promise.resolve()
    }
  }
}
