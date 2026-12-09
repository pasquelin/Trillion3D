// The distance-field kernel a session compiled on a device is the one a later session on that device
// builds with (`../../../gpu/core/pipelineCache.ts`): a world opened after another — or after the
// engine's preparation — compiles it no more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { sessionHandle } from '../../../gpu/core/sessionHandle.ts'
import { startVoxelKernel } from './voxelKernel.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

test('two sessions on one device compile the distance-field kernel once', async () => {
  const gpu = fakeDevice({ ...BACKEND, asyncPipelines: true })
  const kernels = () =>
    gpu.computePipelines.filter(({ label }) => label?.includes('distance field kernel')).length
  const first = sessionHandle(gpu.device, '@t3d:1')
  startVoxelKernel(first.device)
  await turns(5)
  assert.equal(kernels(), 1, 'the first session compiles it')
  first.release()
  startVoxelKernel(sessionHandle(gpu.device, '@t3d:2').device)
  await turns(5)
  assert.equal(kernels(), 1, 'the next one finds it made')
})
