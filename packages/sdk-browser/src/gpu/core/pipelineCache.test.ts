// A pipeline a device compiled for one session is the one a later session on it binds: found by
// what it is made of, never compiled twice; one still building is shared; a refused one is asked
// again; one naming an object no session made is built as asked; one built for owners is let go
// with the last of them, never while the engine asked it; one made of a module that holds a
// material's program goes with that module, and is counted on its device while it lives; two
// texts of one word are two pipelines; another stage of one module — its entry point, its constants —
// is another pipeline.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { moduleCode } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { textWord } from '../../../../math/src/scalar/textHash.ts'
import { sessionHandle, sharedGpuDevice } from './sessionHandle.ts'
import {
  buildComputePipeline,
  preparedComputePipeline,
} from '../../lighting/deferred/fullscreen.ts'
import {
  LINGERING,
  LINGER_MS,
  lingerPipelines,
  noteCreated,
  pipelinesKept,
  programModulesLive,
  releasePipelines,
} from './pipelineCache.ts'
import { GRAPH_VALUES_DECL } from '../../materials/graph/valuesStruct.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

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

/** A device whose compiles are counted, never kept: the fake device's own list holds each
 *  descriptor, and with it its module. */
function countedDevice() {
  const { device } = fakeDevice()
  const compiles: object[] = []
  device.createComputePipelineAsync = () => {
    const made = {} as GPUComputePipeline
    compiles.push(made)
    return Promise.resolve(made)
  }
  const { device: handle } = sessionHandle(device, '@t3d:6')
  /** The module of a set of the session's programs — a graph's, `n` naming its text —, its
   *  pipeline asked as the engine asks. */
  const built = async (n = 0) => {
    const descriptor = describe(handle, `${GRAPH_VALUES_DECL}_${n}{v:array<vec4f,1>,}\n${CODE}`)
    await buildComputePipeline(handle, descriptor)
    return descriptor.compute.module
  }
  return { handle, shared: sharedGpuDevice(handle), compiles, built }
}

test('the pipelines of a module that holds a material’s program go with the last that holds them, kept a while', async () => {
  const { handle, shared, compiles, built } = countedDevice()
  await buildComputePipeline(handle, describe(handle))
  const first = new WeakRef(await built())
  // The second set, held here until let go below.
  const live = [await built()]
  assert.equal(compiles.length, 2, 'a set of the same programs finds the pipeline made')
  assert.ok(await collectUntil(() => !first.deref()), 'the first set let go')
  assert.ok(
    !(await collectUntil(() => pipelinesKept(shared).held < 2, 5, 20)),
    'held by the set still made',
  )
  const gone = new WeakRef(live[0])
  live.length = 0
  assert.ok(await collectUntil(() => !gone.deref() && pipelinesKept(shared).held === 1, 20, 20))
  assert.deepEqual(pipelinesKept(shared), { kept: 2, held: 1 }, 'kept a while, the engine’s held')
  await built()
  assert.equal(compiles.length, 2, 'a set made again finds it made')
})

test('a pipeline let go lingers till LINGERING others were let go since, the oldest first', async () => {
  const { handle, shared, compiles } = countedDevice()
  const asked = (n: number, owner?: object) =>
    buildComputePipeline(handle, describe(handle, `${CODE}\n// set ${n}`), owner)
  const owners = Array.from({ length: LINGERING + 1 }, () => ({}))
  for (const [n, owner] of owners.entries()) await asked(n, owner)
  // The second let go first; the first let go, then asked again — held, no longer lingering, so
  // taking no room among them —, and let go again once the others were: the newest of them then.
  lingerPipelines(owners[1])
  lingerPipelines(owners[0])
  await asked(0, owners[0])
  for (let n = 2; n <= LINGERING; n++) lingerPipelines(owners[n])
  assert.deepEqual(pipelinesKept(shared), { kept: LINGERING + 1, held: 1 }, 'none gone yet')
  lingerPipelines(owners[0])
  assert.deepEqual(pipelinesKept(shared), { kept: LINGERING, held: 0 }, 'the oldest gone')
  const before = compiles.length
  await asked(1)
  assert.equal(compiles.length, before + 1, 'the oldest let go compiled again')
  await asked(0)
  await asked(2)
  assert.equal(compiles.length, before + 1, 'the others found made')
})

test('pipelines let go go once none was let go for LINGER_MS', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { handle, shared } = countedDevice()
  const owner = {}
  await buildComputePipeline(handle, describe(handle, `${CODE}\n// a set let go`), owner)
  await buildComputePipeline(handle, describe(handle))
  lingerPipelines(owner)
  t.mock.timers.tick(LINGER_MS - 1)
  assert.deepEqual(pipelinesKept(shared), { kept: 2, held: 1 }, 'kept a while')
  t.mock.timers.tick(1)
  assert.deepEqual(pipelinesKept(shared), { kept: 1, held: 1 }, 'gone at rest, the engine’s kept')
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

// The modules a session's handle makes that hold a material's program are counted on their device
// while they live (`programModulesLive`): the count an edit's proof reads. A module of the engine's
// own text is not counted, nor one noted twice — a preview's, made through the handle it was given.
test("a module that holds a material's program is counted while it lives; the engine's own is not", async () => {
  const { device } = fakeDevice()
  const { device: handle } = sessionHandle(device, '@t3d:7')
  const descriptor = { code: `${GRAPH_VALUES_DECL}{x:f32,}` }
  const live = [handle.createShaderModule(descriptor)]
  handle.createShaderModule({ code: 'fn engine()->f32{return 1.0;}' })
  noteCreated(device, 'createShaderModule', descriptor, live[0])
  assert.equal(programModulesLive(device), 1)
  const gone = new WeakRef(live[0])
  live.length = 0
  assert.ok(await collectUntil(() => !gone.deref() && programModulesLive(device) === 0, 20, 20))
})

test('a later session asking another stage of one module — its entry point or its constants — compiles another pipeline', async () => {
  const { device, computePipelines } = fakeDevice()
  const first = sessionHandle(device, '@t3d:1'),
    second = sessionHandle(device, '@t3d:2')
  const code = `override K:u32=0u;\n${CODE}\n@compute @workgroup_size(1) fn other() {}`
  const made = await buildComputePipeline(first.device, describe(first.device, code))
  first.release()
  const stage = (entryPoint: string, constants?: Record<string, number>) => {
    const descriptor = describe(second.device, code)
    return buildComputePipeline(second.device, {
      ...descriptor,
      compute: { ...descriptor.compute, entryPoint, ...(constants && { constants }) },
    })
  }
  assert.notEqual(await stage('other'), made, 'another entry point, another pipeline')
  assert.notEqual(await stage('main', { K: 1 }), made, 'other constants, another pipeline')
  assert.equal(await stage('main'), made, 'the same stage, the same pipeline')
  assert.equal(computePipelines.length, 3)
})
