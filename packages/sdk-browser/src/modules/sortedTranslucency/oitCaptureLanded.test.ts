// A capture's view is fresh: its sorted buffers are its own, asked at its first image, and its images ask and adopt them as a frame's do
// (`oitBuffersOf`). Once its images are drawn, the capture waits for what the sorting swapped in and draws its last image again after each
// answer (`drawLanded`, through `barrierAnswer` and `oitLanding`). Round 9 on the captures (M4) said the buffers are answered "landed" once
// whether or not an image already drew with them, so that every capture that sorts draws its last image twice; the capture author said an
// image that adopts them clears them (`oitGrantLanded` then answers nothing). Played here: buffers taken by one of its images ask no image
// more; buffers landed after its last image, or still in flight then, are drawn once more, sorted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { dropSubmitted } from '../../gpu/core/frameRetire.ts'
import { noteFirstImage, pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { disposeOit, oitBuffersOf, startOitCombine } from './oitResources.ts'
import { oitLanding } from './oitPass.ts'
import { PIXELS, SAMPLES, session, settle } from './oitResources.fixture.ts'

installGpuGlobals()

/** The labels of the sorted buffers the device makes. */
const SORTED = 'Trillion3D sorted translucency'

/** The device's verdicts on the sorted buffers held until the returned function is called: every error scope open as one is made answers
 *  then (`deviceMade` awaits its out-of-memory scope); the others answer as they did. */
function holdSortedVerdicts(device: GPUDevice) {
  const open: boolean[] = []
  let holding = true,
    release = () => {}
  const released = new Promise<void>((done) => (release = done))
  const push = device.pushErrorScope.bind(device),
    pop = device.popErrorScope.bind(device),
    create = device.createBuffer.bind(device)
  Object.assign(device, {
    pushErrorScope: (filter: GPUErrorFilter) => (open.push(false), push(filter)),
    createBuffer(descriptor: GPUBufferDescriptor) {
      if (descriptor.label?.startsWith(SORTED)) open.fill(true)
      return create(descriptor)
    },
    popErrorScope() {
      const held = open.pop(),
        verdict = pop()
      return held && holding ? released.then(() => verdict) : verdict
    },
  })
  return () => {
    holding = false
    release()
  }
}

/** A capture's view in a session past its first image whose project sorts one translucent layer, its combination compiled; `draw` is one
 *  of its images, `landed` the capture's wait for what the sorting swapped in, an image drawn after each answer (`drawLanded`). */
async function captureView() {
  const s = session(Infinity)
  const { device } = s.gpu
  noteFirstImage(device)
  startOitCombine(device)
  await pipelinesSettled(device)
  const rt = {
    context: { sortedTranslucentPixels: true },
    diag: s.host.diag,
    run: s.host.run,
    vis: { blendPipelines: { oit: {} } },
    blendState: { blendGpu: [{}], retiredItems: 0 },
    gpu: { device, translucency: { extent: [100, 100] } },
  } as never as WebgpuPagesRuntime
  /** Whether each image drawn sorted its layers. */
  const sorted: boolean[] = []
  const draw = async () => {
    const encoder = s.encode()
    sorted.push(oitBuffersOf(device, rt.gpu, encoder, PIXELS, SAMPLES, rt) !== undefined)
    await settle()
    dropSubmitted(encoder)
  }
  const landed = async () => {
    for (let round = 0, answer = oitLanding(rt); answer; answer = oitLanding(rt), round++) {
      assert.ok(round < 4, 'the waits end')
      await answer
      await draw()
    }
  }
  const finish = () => {
    disposeOit(device, rt.gpu)
    s.finish()
  }
  return { device, sorted, draw, landed, finish }
}

test('a capture of four images whose buffers land while it draws, taken by one of its images, draws each image once: none more for them', async () => {
  const view = await captureView()
  try {
    for (let image = 0; image < 4; image++) await view.draw()
    assert.deepEqual(
      view.sorted,
      [false, true, true, true],
      'asked by the first, taken by the second',
    )
    await view.landed()
    assert.equal(view.sorted.length, 4, 'four images, its last drawn once')
  } finally {
    view.finish()
  }
})

test('a capture whose buffers land after its last image draws exactly one image more, the one it reads, sorted', async () => {
  const view = await captureView()
  const release = holdSortedVerdicts(view.device)
  try {
    for (let image = 0; image < 4; image++) await view.draw()
    assert.deepEqual(view.sorted, [false, false, false, false], 'the device has not answered')
    release()
    await settle()
    await view.landed()
    assert.deepEqual(view.sorted, [false, false, false, false, true], 'one more, sorted')
  } finally {
    view.finish()
  }
})

test('a capture whose buffers are still in flight after its last image waits for them and draws exactly one image more, sorted', async () => {
  const view = await captureView()
  const release = holdSortedVerdicts(view.device)
  try {
    for (let image = 0; image < 4; image++) await view.draw()
    const landing = view.landed()
    await settle()
    assert.equal(view.sorted.length, 4, 'waiting for the device: nothing drawn')
    release()
    await landing
    assert.deepEqual(view.sorted, [false, false, false, false, true], 'one more, sorted')
  } finally {
    view.finish()
  }
})
