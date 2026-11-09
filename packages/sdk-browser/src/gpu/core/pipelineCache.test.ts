// A pipeline a device compiled for one session is the one a later session on it binds: found by
// what it is made of, never compiled twice; one still building is shared; a refused one is asked
// again; one naming an object no session made is built as asked; one built for an owner is let go
// with it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { sessionHandle } from './sessionHandle.ts'
import {
  buildComputePipeline,
  preparedComputePipeline,
} from '../../lighting/deferred/fullscreen.ts'
import { releasePipelines } from './pipelineCache.ts'

const CODE = '@compute @workgroup_size(1) fn main() {}'

/** A compute descriptor as a session describes it: its own module and layouts, made through its
 *  handle, labelled as that session labels it. */
function describe(device: GPUDevice, code = CODE, label = 'stage') {
  const group = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }],
  })
  return {
    label,
    layout: device.createPipelineLayout({ bindGroupLayouts: [group] }),
    compute: { module: device.createShaderModule({ code }), entryPoint: 'main' },
  } satisfies GPUComputePipelineDescriptor
}

test('a later session on the device binds the pipeline an earlier one compiled', async () => {
  const { device, computePipelines } = fakeDevice()
  const first = sessionHandle(device, '@t3d:1'),
    second = sessionHandle(device, '@t3d:2')
  const made = await buildComputePipeline(first.device, describe(first.device))
  first.release()
  // The next session describes it with objects of its own, under another label.
  const again = preparedComputePipeline(second.device, describe(second.device, CODE, 'renamed'))
  await again.prepare()
  assert.equal(again.get(), made, 'the same pipeline')
  assert.equal(computePipelines.length, 1, 'compiled once')
  await buildComputePipeline(second.device, describe(second.device, `${CODE}\n// other`))
  assert.equal(computePipelines.length, 2, 'other code, another pipeline')
})

test('a build in flight shared, a refusal asked again, an unnoted one never kept', async () => {
  const { device, computePipelines } = fakeDevice()
  const compile = device.createComputePipelineAsync
  let refuse = true
  device.createComputePipelineAsync = (descriptor) =>
    refuse ? Promise.reject(new DOMException('lost mid-compile')) : compile.call(device, descriptor)
  const { device: handle } = sessionHandle(device, '@t3d:3')
  await assert.rejects(buildComputePipeline(handle, describe(handle)))
  refuse = false
  const [a, b] = await Promise.all([
    buildComputePipeline(handle, describe(handle)),
    buildComputePipeline(handle, describe(handle)),
  ])
  assert.equal(a, b, 'one build for both')
  assert.equal(computePipelines.length, 1, 'the refusal kept nothing')
  // Made on the device itself, outside any session: nothing notes it, each build is its own.
  await buildComputePipeline(device, describe(device))
  await buildComputePipeline(device, describe(device))
  assert.equal(computePipelines.length, 3)
})

test('a pipeline built for an owner is let go with it, the engine’s own kept', async () => {
  const { device, computePipelines } = fakeDevice()
  const { device: handle } = sessionHandle(device, '@t3d:4')
  const owner = {}
  const graphClass = () => describe(handle, `${CODE}\n// a graph's class`)
  await buildComputePipeline(handle, graphClass(), owner)
  await buildComputePipeline(handle, describe(handle))
  await buildComputePipeline(handle, graphClass(), owner)
  await buildComputePipeline(handle, describe(handle))
  assert.equal(computePipelines.length, 2, 'each kept while its owner stands')
  releasePipelines(owner)
  await buildComputePipeline(handle, graphClass(), owner)
  await buildComputePipeline(handle, describe(handle))
  assert.equal(computePipelines.length, 3, 'the owner’s compiled again, the engine’s found')
})
