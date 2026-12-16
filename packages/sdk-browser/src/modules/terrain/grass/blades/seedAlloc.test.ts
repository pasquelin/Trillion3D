// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import { ensureGroundClipmap } from './groundClipmap.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import {
  bladeSeedValuesOf,
  ensureBladeLists,
  releaseBladeListsView,
  sweepBladeLists,
} from './bladeLists.ts'
import { bladeSeedValues, type BladeSeedView } from './seed.ts'
import { bladeSeedStages, encodeBladeSeed } from './seedPass.ts'

// A variety sown image after image from a still eye: its values written into its own, its lists
// found again, its groups and their entries kept, the view swept — where each image made the
// values' thirty lists and records, six planes, and the seeding group's entries' function.
test('a variety sown image after image allocates nothing', async () => {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice,
    gpu = {},
    key = {}
  const blades = checkedGrass({ layer: 'grass', varieties: [{ blades: {} } as never] }, [
    { name: 'rock' },
    { name: 'grass' },
  ]).blades[0] as CheckedBlades
  const m = new Array<number>(16).fill(0)
  m[8] = 1
  m[5] = 1
  m[3] = 1
  m[14] = 0.1
  // The eye moves image after image: its own array, the view's read-only tuple written through it.
  const eye: [number, number, number] = [20, 3, 20]
  const view: BladeSeedView = {
    eye,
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
  const ground: readonly [number, number] = [-5, 5]
  await Promise.all(bladeSeedStages(device).map((s) => s.prepare()))
  const texture = (format: GPUTextureFormat, layers = 1) =>
    device.createTexture({
      size: [4, 4, layers],
      format,
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
  const levels = device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM })
  const targets = {
    ground: ensureGroundClipmap(device, hillsTerrain(), 1, gpu),
    depth: {
      resources: [
        texture('r32float').createView({ dimension: '2d-array' }),
        texture('r32uint', 2).createView({ dimension: '2d-array' }),
        { buffer: levels },
      ] as [GPUTextureView, GPUTextureView, GPUBufferBinding],
    },
    albedo: texture('rgba16float').createView(),
  }
  // The queue's writes and the pass's commands are the device's to record: the measure is the seeding's.
  device.queue.writeBuffer = () => {}
  const quiet = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups() {},
    dispatchWorkgroupsIndirect() {},
    end() {},
  }
  const encoder = {
    clearBuffer() {},
    beginComputePass: () => quiet,
  } as unknown as GPUCommandEncoder
  let missed = 0
  const sow = (i: number) => {
    eye[0] = 20 + (i & 1) * 0.01
    const values = bladeSeedValues(blades, 1, 7, view, ground, bladeSeedValuesOf(gpu, key))
    if (!values) missed++
    else if (!encodeBladeSeed(device, encoder, ensureBladeLists(device, gpu, key), values, targets))
      missed++
    sweepBladeLists(gpu)
  }
  sow(0)
  const groups = fake.bindGroups.length
  const bytes = grown(sow, [bladeSeedValues, ensureBladeLists, encodeBladeSeed, sweepBladeLists])
  assert.equal(missed, 0, 'sown at every image')
  assert.equal(fake.bindGroups.length, groups, 'no group made')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  releaseBladeListsView(gpu)
})
