// A model's manifest read while a session runs asks the deformation stage's pipelines at once, for
// a primitive that deforms, before any source of it joins: the compute the join makes finds them
// on the device, compiled once. A manifest that deforms nothing asks none, nor one a world whose
// deformation module is off reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { sessionHandle } from '../../gpu/core/sessionHandle.ts'
import { families } from '../../session/host/families.ts'
import { foreseeWebgpuManifest } from './webgpuAppend.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { Primitive } from '../../../../sdk-core/src/contracts/geometry.ts'

/** A running session on `device`, its page pool made, under the deformation module's word
 *  `drawn`: what the foresight reads. */
const running = (device: GPUDevice, drawn = true) =>
  ({
    context: { deformationGate: { drawn } },
    gpu: { device, cache: {} },
    vis: {},
    run: { lost: false },
  }) as unknown as WebgpuPagesRuntime

const manifest = (deformation: Primitive['deformation']) => ({
  primitives: [{ deformation } as Primitive],
})

const turns = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
}

test('a deforming manifest asks the stage at its read; the join compiles none again', async () => {
  const { device, computePipelines } = fakeDevice()
  const { device: handle } = sessionHandle(device, '@t3d:1')
  const rt = running(handle)
  foreseeWebgpuManifest(rt, manifest(null))
  await turns()
  assert.equal(computePipelines.length, 0, 'nothing deforms: nothing asked')
  foreseeWebgpuManifest(rt, manifest({ joints: [0, 0, 0, 1], targets: [] }))
  const code = await families.deformation.load()
  await turns()
  const asked = computePipelines.map((stage) => stage.compute.entryPoint)
  assert.deepEqual(asked.sort(), ['deform', 'deformListed', 'poseTracks'], 'asked at the read')
  // The source joins: its compute binds the pipelines the read asked.
  await code.createDeformationCompute(handle)
  assert.equal(computePipelines.length, 3, 'compiled once')
})

test('a deforming manifest read while the deformation module is off asks nothing', async () => {
  const { device, computePipelines } = fakeDevice()
  const { device: handle } = sessionHandle(device, '@t3d:2')
  foreseeWebgpuManifest(running(handle, false), manifest({ joints: [0, 0, 0, 1], targets: [] }))
  await turns()
  assert.equal(computePipelines.length, 0)
})
