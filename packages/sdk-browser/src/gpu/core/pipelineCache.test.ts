// A pipeline a device compiled for one session is the one a later session on it binds: found by
// what it is made of, never compiled twice; one still building is shared; a refused one is asked
// again; one naming an object no session made is built as asked; one built for owners is let go
// with the last of them, never while the engine asked it; two texts of one word are two pipelines.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { moduleCode } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { textWord } from '../../../../math/src/scalar/textHash.ts'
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

test('a pipeline goes with the last owner that asked it, never while the engine asked it', async () => {
  const { device, computePipelines } = fakeDevice()
  const { device: handle } = sessionHandle(device, '@t3d:5')
  const a = {},
    b = {}
  // Was: only the owner that started the build was counted, so the first to let go dropped it
  // under the others — another class of the same program, or the engine's own pass.
  const shared = () => describe(handle, `${CODE}\n// two classes of one program`)
  await buildComputePipeline(handle, shared(), a)
  await buildComputePipeline(handle, shared(), b)
  await buildComputePipeline(handle, shared(), b)
  assert.equal(computePipelines.length, 1, 'built once for both')
  releasePipelines(a)
  await buildComputePipeline(handle, shared(), b)
  assert.equal(computePipelines.length, 1, 'kept while the other owner holds it')
  releasePipelines(b)
  await buildComputePipeline(handle, shared(), b)
  assert.equal(computePipelines.length, 2, 'gone with the last, asked twice by it or not')
  const engine = () => describe(handle, `${CODE}\n// a class's and the engine's`)
  await buildComputePipeline(handle, engine(), a)
  await buildComputePipeline(handle, engine())
  releasePipelines(a)
  await buildComputePipeline(handle, engine(), a)
  assert.equal(computePipelines.length, 3, 'one the engine asked is never let go')
})

/** Two shader texts of one word (`textWord`), apart in a comment alone: found by a walk over the
 *  48 bits of the two lanes a fourth character cannot set, then that character. */
const MET = [
  [0x99b7, 0xe60e, 0x2dff, 0x0041],
  [0xbcda, 0xc83f, 0x80ed, 0xc265],
].map((units) => `// ${units.map((unit) => String.fromCharCode(unit)).join('')}\n${CODE}`)

test('two shaders whose texts share one word are two pipelines, never one served for the other', async () => {
  assert.equal(textWord(MET[0]), textWord(MET[1]), 'one word for two texts')
  const { device, computePipelines } = fakeDevice()
  const { device: handle } = sessionHandle(device, '@t3d:6')
  const first = await buildComputePipeline(handle, describe(handle, MET[0]))
  const second = await buildComputePipeline(handle, describe(handle, MET[1]))
  assert.notEqual(second, first, 'the second text’s own')
  assert.equal(moduleCode(Reflect.get(second, 'module') as GPUShaderModule), MET[1])
  assert.equal(computePipelines.length, 2)
  assert.equal(await buildComputePipeline(handle, describe(handle, MET[0])), first, 'kept')
})
