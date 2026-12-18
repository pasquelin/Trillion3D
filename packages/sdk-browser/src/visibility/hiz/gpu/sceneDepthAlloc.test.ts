// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createGpuHiz } from './factory.ts'
import { hizSceneDepthPipelines } from './pipelines.ts'

// The pyramid built again over the scene's depth (`encodeFromDepth`), image after image, by two
// views that take turns with their own pyramid and their own depth: each view's groups made by its
// first image, none after, nothing allocated.
test('the build over the scene’s depth, two views taking turns, makes no group and allocates nothing', async () => {
  const { device, bindGroups } = fakeDevice()
  const hiz = await createGpuHiz(device, 16, 16)
  assert.ok(hiz)
  const { build, full } = hizSceneDepthPipelines(device)
  await Promise.all([build.prepare(), full.prepare()])
  const depth = (label: string) =>
    device.createTexture({ label, size: [16, 16], format: 'depth32float', usage: 4 }).createView()
  const main = hiz.swap(undefined)
  hiz.resize(device, 16, 16)
  const side = hiz.swap(main)
  const views = [
    { pyramid: main, depth: depth('main') },
    { pyramid: side, depth: depth('side') },
  ]
  // The queue's writes — a view's build words sent at its swap — are the device's to record: the
  // measure is the build's.
  device.queue.writeBuffer = () => {}
  const quiet = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups() {},
  } as unknown as GPUComputePassEncoder
  const open = { pass: quiet }
  let missed = 0
  const image = (i: number) => {
    const view = views[i & 1]!
    hiz.swap(view.pyramid)
    if (!hiz.encodeFromDepth(open, view.depth, (i & 2) !== 0)) missed++
  }
  for (let i = 0; i < 4; i++) image(i)
  const groups = bindGroups.length
  const bytes = grown(image, [image])
  assert.equal(missed, 0, 'built at every image')
  assert.equal(bindGroups.length, groups, 'no group made after each view’s first image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  hiz.dispose()
})
