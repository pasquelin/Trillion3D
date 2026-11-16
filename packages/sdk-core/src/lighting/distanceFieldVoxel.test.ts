// The kernel's voxel on the CPU (`distanceFieldVoxel.fixture.ts`), the stand-in for the device every field test measures through: the
// law it holds on a box, whose faces, edges and corners lie on voxel centres as every box's grid puts them — a voxel on an edge left to
// the CPU, where single precision and the exact point may tell its sign apart; one on a face settled inside; one outside settled
// outside —, and the shipped text's own words on the box's voxels, the text run in JavaScript.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../sdk-browser/src/materials/texture/shaderRun.fixture.ts'
import { boxTriangles } from '../../../sdk-browser/src/placement/coplanar/coplanar.fixture.ts'
import { fromF32Bits } from '../../../math/src/float/bits.ts'
import { kernelPlanOf } from './distanceFieldGpu.fixture.ts'
import { prepareField, voxelJobOf, type VoxelJob } from './distanceFieldGpu.ts'
import { BRICK_VOXELS } from './distanceFieldGrid.ts'
import {
  DISTANCE_FIELD_KERNEL_DOUBTFUL,
  DISTANCE_FIELD_KERNEL_WGSL,
} from './distanceFieldKernel.ts'
import type { Scene } from './distanceFieldScene.ts'
import { kernelField } from './distanceFieldVoxel.fixture.ts'

/** A box 50 cm wide standing on y = 0 and the job of its field; `at` the rank of the voxel `x, y, z` of the last mip's one brick, a voxel
 *  every 10 cm from (-35, -10, -35): the box's faces at the second voxel and the seventh along each axis. */
function boxJob() {
  const { points, index } = boxTriangles(0.5)
  const { scene, grid, directions, touched } = kernelPlanOf({ positions: points, indices: index })
  const job = voxelJobOf(prepareField(scene, grid.mips, directions, touched))
  const first = job.count - BRICK_VOXELS
  return { scene, job, at: (x: number, y: number, z: number) => first + x + 8 * y + 64 * z }
}

/** The stand-in's two words for each voxel `ats` of `job`. */
function standIn(scene: Scene, job: VoxelJob, ats: readonly number[]) {
  const field = kernelField(job.words, scene)
  return ats.map((at) => {
    const words = new Uint32Array(2)
    field(job.points.subarray(4 * at, 4 * at + 4), words)
    return words
  })
}

const doubtful = (words: ArrayLike<number>) => (words[1] & DISTANCE_FIELD_KERNEL_DOUBTFUL) !== 0
const negative = (words: ArrayLike<number>) => words[0] >>> 31 === 1

// Mutants, each red, in `distanceFieldVoxel.fixture.ts`: the rays in doubt out of the voxel's doubt (`(!inside && back + open >= enough)`
// as `false`: the edge settles); the start not pulled back (`f(PULLBACK * trace)` as `0`: every ray of the face starts on it, in doubt).
test('a voxel on the edge of a box is left to the CPU, one on its face is settled inside, one off it outside', () => {
  const { scene, job, at } = boxJob()
  const voxels = { edge: at(3, 1, 1), face: at(3, 1, 4), outside: at(3, 3, 0) }
  // About the box's centre (0, 25, 0), the mip in the fourth float.
  const points = { edge: [-5, -25, -25, 2], face: [-5, -25, 5, 2], outside: [-5, -5, -35, 2] }
  for (const [name, voxel] of Object.entries(voxels))
    assert.deepEqual(
      Array.from(job.points.subarray(4 * voxel, 4 * voxel + 4)),
      points[name as keyof typeof points],
      name,
    )
  const [edge, face, outside] = standIn(scene, job, Object.values(voxels))
  assert.ok(
    doubtful(edge),
    'on the edge of the faces y = 0 and z = -25: every ray meets it at an edge',
  )
  assert.ok(
    !doubtful(face) && negative(face),
    'off the face’s diagonal: the rays out meet it from behind',
  )
  assert.ok(!doubtful(outside) && !negative(outside), 'ten centimetres off the face z = -25')
})

// The text the device runs (`DISTANCE_FIELD_KERNEL_WGSL`), its constants as it declares them, run in double precision: the stand-in's
// second word — the back faces met for certain, the echo, the doubt — is the text's on every voxel of the sample, its sign too, its
// distance within the doubt (the nearest triangle's distance is measured otherwise, `kernelField`).
test('the stand-in writes what the shipped kernel writes on a box’s corner, edge, face, diagonal and on either side', () => {
  const { scene, job, at } = boxJob()
  const ats = [
    at(1, 1, 1),
    at(3, 1, 1),
    at(3, 1, 4),
    at(4, 1, 4),
    at(3, 3, 0),
    at(3, 3, 3),
    at(0, 0, 0),
  ]
  for (let k = 9; k < BRICK_VOXELS; k += 50) ats.push(job.count - BRICK_VOXELS + k)
  const declared = DISTANCE_FIELD_KERNEL_WGSL.matchAll(/^const (\w+): \w+ = ([\d.e+-]+)u?;$/gm)
  const values: number[][] = []
  const { field } = shaderRun<{ field: (id: number[]) => void }>(
    DISTANCE_FIELD_KERNEL_WGSL,
    ['field'],
    {
      ...Object.fromEntries([...declared].map(([, name, value]) => [name, Number(value)])),
      params: { first: 0, count: ats.length },
      scene: Array.from({ length: job.words.length / 4 }, (_, r) =>
        Array.from(job.words.subarray(4 * r, 4 * r + 4)),
      ),
      points: ats.map((voxel) => Array.from(job.points.subarray(4 * voxel, 4 * voxel + 4))),
      values,
    },
  )
  ats.forEach((_, k) => field([k, 0, 0]))
  const ours = standIn(scene, job, ats)
  assert.ok(
    ours.some(doubtful) &&
      ours.some((w) => !doubtful(w) && negative(w)) &&
      ours.some((w) => !negative(w)),
    'the sample holds voxels in doubt, inside and outside',
  )
  const doubt = fromF32Bits(job.words[7])
  ats.forEach((voxel, k) => {
    const [distance, second] = values[k]
    assert.equal(ours[k][1], second, `voxel ${voxel}: the back faces, the echo, the doubt`)
    assert.equal(negative(ours[k]), negative(values[k]), `voxel ${voxel}: the sign`)
    const apart = Math.abs(fromF32Bits(ours[k][0]) - fromF32Bits(distance))
    assert.ok(apart <= doubt, `voxel ${voxel}: the distance, ${apart} apart`)
  })
})
