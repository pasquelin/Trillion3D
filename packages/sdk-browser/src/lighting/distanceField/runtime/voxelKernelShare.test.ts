// The image's share unknown (`imageShareMs`, `VoxelPace.shareMs`): while the refresh is not measured no chunk goes, the build taking
// each image's turn and sending nothing — where a share of none sent the least chunk each image, sixteen workgroups, each paying the
// 1.5 ms every chunk pays whatever its size for a hundredth of a build: seven of them on the mirror chart before its refresh was
// measured (#1598). The first chunk goes the image the share is known. A chunk in flight still lands while the share is unknown.
// Mutants, each red: `|| share === undefined` dropped from the kernel's send (the first chunk goes at the first image);
// `refreshMs === null ? undefined :` dropped from `imageShareMs` (a share of none read).
import test from 'node:test'
import assert from 'node:assert/strict'
import { DISTANCE_FIELD_KERNEL_WORKGROUP as WORKGROUP } from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import { createImagePace, createVoxelKernel, imageShareMs } from './voxelKernel.ts'
import { device, job, settle } from './voxelKernel.fixture.ts'

test('no chunk goes while the image’s share is unknown, the first the image it is known, and one in flight lands meanwhile', async () => {
  const { gpu, seen } = device()
  let refreshMs: number | null = null
  const pace = createImagePace(() => imageShareMs(refreshMs, 10, false, false))
  const landed: number[] = []
  const built = createVoxelKernel(gpu, pace)(job(WORKGROUP * (64 + 16)), (first) =>
    landed.push(first),
  )
  await settle()
  const image = async () => {
    pace.submitted()
    await settle()
  }
  for (let k = 0; k < 3; k++) await image()
  assert.equal(seen.submits, 0, 'three images, the refresh not measured')
  refreshMs = 1000 / 120
  await image()
  assert.equal(seen.submits, 1, 'the image the share is known: the first chunk')
  refreshMs = null
  await image()
  assert.equal(seen.submits, 1, 'the share unknown again: none sent')
  assert.deepEqual(landed, [0], 'the first landed meanwhile')
  refreshMs = 1000 / 120
  await image()
  await image()
  await built
  assert.deepEqual(landed, [0, 64 * WORKGROUP])
})

// While the kernel's program compiles, a build goes to the workers whole rather than wait for it (`runtimeFields.ts`) — never on the
// world's clock, whose fields land in the same images run after run (#1599). Mutants, each red: `|| pace.shareMs() === Infinity` dropped
// from `ready`; `pipeline.then(done, done)` dropped from `programOf` (never ready).
test('a kernel’s program is ready once its pipeline landed, and at once on the world’s clock', async () => {
  const kernel = createVoxelKernel(
    device().gpu,
    createImagePace(() => 1),
  )
  assert.equal(kernel.ready(), false, 'compiling')
  await kernel.program
  assert.equal(kernel.ready(), true, 'landed')
  assert.equal(
    createVoxelKernel(
      device().gpu,
      createImagePace(() => Infinity),
    ).ready(),
    true,
  )
})
