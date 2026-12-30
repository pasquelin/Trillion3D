// The scene trace's culling pass (`sceneCullPass.ts`): encoded each image under every mode, for a ray's walk reads the boxes it writes;
// nothing before its kernel lands, and every placement then stays in, its box not known; the copies' kernel for a table that holds
// their words, once it landed, its groups made again and the swap told, which an accumulation restarts at.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { DagReadTables } from '../../../geometry/dag/shader/bindings.ts'
import { createCullGroups, encodeSceneCull } from './sceneCullPass.ts'
import { NO_GATE } from '../../deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling, pipelinesSettled } from '../../deferred/compileLedger.ts'

/** The blocks of the placement tree's members the table has room for. */
const BLOCKS = 65

/** A fake device, the culling pass's bound buffers and views on it, and its groups. */
function cullPass() {
  const gpu = fakeDevice()
  const { device } = gpu
  const buffer = (usage: number) => device.createBuffer({ size: 256, usage })
  const bound = {
    params: buffer(GPUBufferUsage.UNIFORM),
    table: buffer(GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST),
    views: { nodes: {}, frames: {}, worlds: {}, tree: {} } as unknown as DagReadTables,
  }
  return { gpu, device, bound, groups: createCullGroups() }
}

test('the words and the boxes are written each image, none before the kernel lands', async () => {
  const { gpu, device, bound, groups } = cullPass()
  const encode = (placements = 3, blocks = BLOCKS) =>
    encodeSceneCull(
      device,
      device.createCommandEncoder(),
      groups,
      bound,
      placements,
      blocks,
      NO_GATE,
    )
  assert.equal(encode(), false, 'the first call starts the compile, no pass until it lands')
  await new Promise((done) => setTimeout(done, 0))
  assert.equal(encode(0), false, 'no placement, no pass')
  assert.equal(encode(5), true)
  assert.equal(encode(), true, 'each image')
  assert.equal(gpu.computePasses.length, 2)
  const dispatches = () =>
    gpu.computePasses.at(-1)!.commands.filter(([name]) => name === 'dispatchWorkgroups').length
  assert.equal(dispatches(), 2, 'the placements, then the boxes round the tree’s blocks')
  encode(3, 0)
  assert.equal(dispatches(), 1, 'no tree: the placements alone')
})

test('a first image with no placement waits on no culling kernel, whose compile starts all the same', () => {
  const { device, bound, groups } = cullPass()
  const encode = (placements: number) =>
    encodeSceneCull(
      device,
      device.createCommandEncoder(),
      groups,
      bound,
      placements,
      BLOCKS,
      NO_GATE,
    )
  assert.equal(encode(0), false)
  assert.equal(pipelinesCompiling(device), false, 'no pass: the first image waits for none')
  assert.notEqual(pipelinesSettled(device), undefined, 'the kernel compiles ahead')
  assert.equal(encode(3), false)
  assert.equal(pipelinesCompiling(device), true, 'a pass to run: the first image waits for it')
})

test('a table that holds the copies’ words is culled by the copies’ kernel once it landed, by the plain one meanwhile; one without them by the plain one', async () => {
  const { gpu, device, bound, groups } = cullPass()
  let swaps = 0
  const swapped = () => void swaps++
  const encode = (copies: boolean) =>
    encodeSceneCull(
      device,
      device.createCommandEncoder(),
      groups,
      bound,
      3,
      BLOCKS,
      NO_GATE,
      copies,
      swapped,
    )
  // The groups the last pass set: made again for the pipeline it runs.
  const groupsSet = () =>
    gpu.computePasses
      .at(-1)!
      .commands.filter(([name]) => name === 'setBindGroup')
      .map(([, args]) => (args as unknown[])[1])
  // The program the last pass set: the copies' measures a copy at its whole copy's centre.
  const copiesRan = () => {
    const [, [pipeline]] = gpu.computePasses
      .at(-1)!
      .commands.find(([name]) => name === 'setPipeline')! as [string, [GPUComputePipeline]]
    const { module } = pipeline as unknown as { module: { code: string } }
    return module.code.includes('stCopyCullDistance')
  }
  encode(false)
  await new Promise((done) => setTimeout(done, 0))
  assert.equal(encode(true), true, 'the plain kernel while the copies’ one compiles')
  assert.equal(copiesRan(), false)
  const plainGroups = groupsSet()
  assert.equal(swaps, 0)
  await new Promise((done) => setTimeout(done, 0))
  assert.equal(encode(true), true)
  assert.equal(copiesRan(), true, 'landed: the copies’ kernel')
  assert.equal(swaps, 1, 'told once: an accumulation restarts')
  const copiesGroups = groupsSet()
  assert.equal(copiesGroups.length, 2)
  for (let g = 0; g < 2; g++)
    assert.notEqual(copiesGroups[g], plainGroups[g], `group ${g} made again`)
  encode(true)
  assert.equal(swaps, 1, 'the same kernel: none told')
  groupsSet().forEach((group, g) => assert.equal(group, copiesGroups[g], `group ${g} kept`))
  assert.equal(encode(false), true)
  assert.equal(copiesRan(), false, 'a table without the copies’ words: the plain kernel')
  assert.equal(swaps, 2)
})

// A session of copies with no placement yet starts the plain kernel's compile beside the copies' one: the plain one culls until
// the copies' one landed, where it was made only by the first image with placements, which then waited for it.
test('a session of copies with no placement starts the plain kernel’s compile too, its stand-in until the copies’ one lands', async () => {
  const { gpu, device, bound, groups } = cullPass()
  assert.equal(
    encodeSceneCull(device, device.createCommandEncoder(), groups, bound, 0, BLOCKS, NO_GATE, true),
    false,
    'no placement, no pass',
  )
  await new Promise((done) => setTimeout(done, 0))
  const programs = gpu.computePipelines.map(
    ({ compute }) => (compute.module as unknown as { code: string }).code,
  )
  assert.ok(
    programs.some((code) => code.includes('stCopyCullDistance')),
    'the copies’ kernel compiles',
  )
  assert.ok(
    programs.some((code) => !code.includes('stCopyCullDistance')),
    'and the plain one, its stand-in',
  )
})
