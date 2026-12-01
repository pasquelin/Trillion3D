// A job withdrawn from the kernel's line (`VoxelJob.signal`, `voxelLine.ts`, #1605): a run-time field's build that got its field from
// the page (`keptFields.ts`) sends no chunk more; the job is held once the chunks it sent landed, at once where none flies, and the job
// behind goes as if it had ended. Where it went on, every chunk of a field already landed was sent to the device for nothing.
// Mutants, each red: the withdrawal not heard (`job.signal?.addEventListener` dropped: every chunk sent); a job withdrawn with none in
// flight left in the line (`if (voxels >= asked.until) end()` dropped from `withdraw`: never held, the job behind never sent).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createImagePace, createVoxelKernel } from './voxelKernel.ts'
import { device, job, settle } from './voxelKernel.fixture.ts'
import { DISTANCE_FIELD_KERNEL_WORKGROUP as WORKGROUP } from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'

test(
  'a job withdrawn sends no chunk more, held once those sent landed; one withdrawn before its first, at once',
  { timeout: 5000 },
  async () => {
    const { gpu, seen } = device()
    const pace = createImagePace(() => 0)
    const kernel = createVoxelKernel(gpu, pace)
    const [first, second] = [new AbortController(), new AbortController()]
    const landed: number[] = []
    let ended = 0
    const built = kernel({ ...job(WORKGROUP * (64 + 3 * 16)), signal: first.signal }, (at) =>
      landed.push(at),
    ).then(() => ended++)
    const behind = kernel({ ...job(WORKGROUP * 64), signal: second.signal }, () => {}).then(
      () => ended++,
    )
    await settle()
    pace.submitted()
    await settle()
    assert.equal(seen.submits, 1, 'its first chunk sent')
    first.abort()
    second.abort()
    await behind
    for (let image = 0; image < 4; image++) {
      pace.submitted()
      await settle()
    }
    await built
    assert.equal(seen.submits, 1, 'no chunk more')
    assert.deepEqual(landed, [0], 'the chunk sent landed')
    assert.equal(ended, 2)
    await kernel.sent()
  },
)

test(
  'a job withdrawn with none of its chunks in flight lets the job behind go',
  { timeout: 5000 },
  async () => {
    const { gpu, seen } = device()
    const pace = createImagePace(() => 0)
    const kernel = createVoxelKernel(gpu, pace)
    const withdraw = new AbortController()
    const first = kernel({ ...job(WORKGROUP * 64), signal: withdraw.signal }, () => {})
    const next: number[] = []
    const behind = kernel(job(WORKGROUP * 64), (at) => next.push(at))
    await settle()
    withdraw.abort()
    await first
    for (let image = 0; image < 3; image++) {
      pace.submitted()
      await settle()
    }
    await behind
    assert.equal(seen.submits, 1, 'the job behind alone sent')
    assert.deepEqual(next, [0])
  },
)
