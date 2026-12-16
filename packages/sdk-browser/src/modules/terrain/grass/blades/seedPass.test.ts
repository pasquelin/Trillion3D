// The seeding's GPU side on the tests' device: one compute pass of four dispatches — the tiles a
// fixed count, their cells indirect from the arguments the pass wrote, the draws' arguments last —,
// its lists made once a variety and a view, found again at no allocation, let go with the view.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { collectUntil } from '../../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { commandArgs } from '../../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import { ensureGroundClipmap } from './groundClipmap.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import {
  BLADE_LISTS_BYTES,
  bladeListsBytes,
  bladeRecordsRoom,
  bladeSeedValuesOf,
  ensureBladeLists,
  releaseBladeListsView,
} from './bladeLists.ts'
import { bladeSeedValues, bladeTileThreads, type BladeSeedView } from './seed.ts'
import { BLADE_RECORD_BYTES } from './seedWgsl.ts'
import { bladeSeedStages, encodeBladeSeed, GRASS_BLADES_SEED_PASS } from './seedPass.ts'

const blades = checkedGrass({ layer: 'grass', varieties: [{ blades: {} } as never] }, [
  { name: 'rock' },
  { name: 'grass' },
]).blades[0] as CheckedBlades

const m = new Array<number>(16).fill(0)
m[2 * 4] = 1
m[1 * 4 + 1] = 1
m[0 * 4 + 3] = 1
m[14] = 0.1
const VIEW: BladeSeedView = {
  eye: [20, 3, 20],
  lift: 1.7,
  localToClip: m,
  forward: [1, 0, 0],
  focal: 600,
  near: 0.1,
  width: 640,
  height: 480,
  pyramid: true,
  albedo: true,
}

/** What the seeding reads from the frame, on `device`: the hills' clipmap, a depth, its pyramid and
 *  a base colour of four texels a side. */
function seedTargets(device: GPUDevice, gpu: object) {
  const ground = ensureGroundClipmap(device, hillsTerrain(), 1, gpu)
  const texture = device.createTexture({
    size: [4, 4, 1],
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const depthTexture = device.createTexture({
    size: [4, 4, 1],
    format: 'r32float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const pyramidTexture = device.createTexture({
    size: [4, 4, 2],
    format: 'r32uint',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const levels = device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM })
  return {
    ground,
    depth: {
      resources: [
        depthTexture.createView({ dimension: '2d-array' }),
        pyramidTexture.createView({ dimension: '2d-array' }),
        { buffer: levels },
      ] as [GPUTextureView, GPUTextureView, GPUBufferBinding],
    },
    albedo: texture.createView(),
  }
}

test('one compute pass sows a variety: tiles, their dispatch, the cells indirect, the draws', async () => {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice,
    gpu = {}
  await Promise.all(bladeSeedStages(device).map((s) => s.prepare()))
  const values = bladeSeedValues(blades, 1, 7, VIEW, [-5, 5], bladeSeedValuesOf(gpu, blades))!
  const lists = ensureBladeLists(device, gpu, blades)
  const targets = seedTargets(device, gpu)
  const encoder = device.createCommandEncoder()
  assert.equal(encodeBladeSeed(device, encoder, lists, values, targets), true)
  const pass = fake.computePasses.find(({ label }) => label === GRASS_BLADES_SEED_PASS)!
  const pipelines = commandArgs(pass.commands, 'setPipeline').map(
    ([p]) => (p as { entryPoint: string }).entryPoint,
  )
  assert.deepEqual(pipelines, ['bladeTiles', 'bladeTileArgs', 'bladeCells', 'bladeDrawArgs'])
  const [[x, y]] = commandArgs(pass.commands, 'dispatchWorkgroups') as [number, number][]
  assert.equal(x! * (y ?? 1) * 64 >= bladeTileThreads(values), true)
  assert.deepEqual(commandArgs(pass.commands, 'dispatchWorkgroupsIndirect'), [[lists.args, 0]])
  // A second image binds the same groups and makes none.
  const groups = fake.bindGroups.length
  encodeBladeSeed(device, device.createCommandEncoder(), lists, values, targets)
  assert.equal(fake.bindGroups.length, groups)
  assert.equal(ensureBladeLists(device, gpu, blades), lists)
  assert.equal(
    bladeListsBytes(gpu),
    BLADE_LISTS_BYTES +
      4 * bladeTileThreads(values) +
      BLADE_RECORD_BYTES * bladeRecordsRoom(values.ditherEnd),
  )
  assert.equal(releaseBladeListsView(gpu), true)
  assert.equal(bladeListsBytes(gpu), 0)
})

test('an image sown holds nothing of its lists nor of what it read once the view lets them go', async () => {
  const held = await (async () => {
    const fake = fakeDevice(),
      device = fake.device as unknown as GPUDevice,
      gpu = {}
    await Promise.all(bladeSeedStages(device).map((s) => s.prepare()))
    const values = bladeSeedValues(blades, 1, 7, VIEW, [-5, 5], bladeSeedValuesOf(gpu, blades))!
    const lists = ensureBladeLists(device, gpu, blades),
      targets = seedTargets(device, gpu)
    assert.equal(
      encodeBladeSeed(device, device.createCommandEncoder(), lists, values, targets),
      true,
    )
    assert.equal(releaseBladeListsView(gpu), true)
    return [new WeakRef(lists), new WeakRef(targets), new WeakRef(targets.ground)]
  })()
  assert.ok(await collectUntil(() => held.every((r) => !r.deref())), 'the last image’s held')
})
