import {
  rayTracingTreeOf,
  soupIndices,
  treeTriangles,
  type RayTracingTree,
} from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { VoxelKernel } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import { planKernel } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.fixture.ts'
import { planOf } from '../../../../../sdk-core/src/lighting/distanceFieldPlan.ts'
import type { TrackedRoot } from '../objectTable.ts'
import {
  finishDistanceField,
  prepareDistanceField,
} from '../../../../../sdk-core/src/lighting/distanceFieldBuild.ts'
import type { RuntimeFieldTasks } from './fieldLine.ts'

/** A tetrahedron of `size` metres, four triangles wound outward. */
export function tetrahedron(size: number) {
  const positions = [0, 0, 0, size, 0, 0, 0, size, 0, 0, 0, size]
  return { positions, indices: [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3] }
}

/** The tree rays walk over the tetrahedron of `size` metres. */
export const treeOf = (size: number) =>
  rayTracingTreeOf(...(Object.values(tetrahedron(size)) as [number[], number[]]))!

export const root = (rayTracing?: ReturnType<typeof rayTracingTreeOf>): TrackedRoot => ({
  runtime: true,
  rayTracing: rayTracing ?? undefined,
  world: { elements: new Float64Array(16) },
})

/** The two CPU halves run here, as the workers run them; `sides` hears the two-sidedness each was asked for. */
export const tasksIn = (sides: boolean[] = []): RuntimeFieldTasks => ({
  plan: async (positions, doubleSided) => {
    sides.push(doubleSided)
    return prepareDistanceField(positions, soupIndices(positions), { doubleSided })
  },
  finish: async (mesh, positions, doubleSided, measured) => {
    sides.push(doubleSided)
    return finishDistanceField(mesh, positions, soupIndices(positions), measured, { doubleSided })
  },
})

/** A kernel that gives every voxel up as dropped, so the CPU measures them all. */
export const dropping: VoxelKernel = async (job, land) =>
  land(0, new Uint32Array(2 * job.count).fill(0xffffffff))

/** A kernel that measures the voxels of `tree`'s field as the device does (`planKernel`): the CPU measures again only those it doubts. */
export function measuring(tree: RayTracingTree, doubleSided: boolean) {
  const { positions } = treeTriangles(tree)
  return planKernel(planOf(positions, soupIndices(positions), { doubleSided })!)
}

/** Lets the queued builds run. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

/** Where a test does not count the fields built (`createRuntimeFields`'s `built`). */
export const uncounted = () => {}
