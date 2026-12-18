// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { settingsWritten } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { bladeListsBytes } from './bladeLists.ts'
import { encodeBlades, releaseBladesOfView } from './bladesFrame.ts'
import { camera, grassOn, ready, session } from './bladesFrame.fixture.ts'

// A whole image of the blades, image after image as the world's clock runs: the wind advanced and
// written, the pushers gathered over each terrain's frame, every variety sown and its uniform
// written, its six draws encoded — its one-triangle range or, with tuftCards, its tufts' cards —
// and the pyramid sealed — where each image made the seeding's view, its targets, and every
// variety's terrain frame again.
async function imagesAllocateNothing(tuftCards: boolean) {
  const { store, entry } = grassOn()
  entry.variety = { ...entry.variety, tuftCards }
  const { fake, device, rt, clock } = session(store)
  await ready(device)
  // The queue's writes and the passes' commands are the device's to record: the measure is the
  // blades'.
  device.queue.writeBuffer = () => {}
  const quiet = {
    setPipeline() {},
    setBindGroup() {},
    setViewport() {},
    dispatchWorkgroups() {},
    dispatchWorkgroupsIndirect() {},
    draw() {},
    drawIndirect() {},
    end() {},
  }
  const encoder = {
    clearBuffer() {},
    beginComputePass: () => quiet,
    beginRenderPass: () => quiet,
  } as unknown as GPUCommandEncoder
  // The pyramid's build is the visibility's to measure: here it records nothing.
  ;(rt.vis.gpuHiz as unknown as { encodeFromDepth: unknown }).encodeFromDepth = () => true
  // No gust drawn: a gust's draw is an event of seconds apart, too rare to be compiled by the
  // optimiser, whose numbers the interpreter boxes — about 450 bytes a gust, one every 5 s at the
  // default frequency —, measured on its own (`scene/wind/gustsAlloc.test.ts`). The wind still
  // blows and advances at every image.
  ;(rt.context as { windGustFrequency?: number }).windGustFrequency = 0
  settingsWritten(rt.context)
  // A camera that walks as a real one does, never on a whole metre: its eye moved in place, along
  // a slow circle of a few metres about the hills' middle — the clipmaps' windows following it.
  const cam = camera(),
    walk = new Float64Array(1)
  // The clipmaps' sends are the device's to record: the measure is the blades'.
  device.queue.writeTexture = () => {}
  let missed = 0
  // The world's clock runs a sixtieth of a second an image, its image stamped as the frame stamps
  // it (`stampMainImage`, whose own clock in milliseconds is the frame's to measure, not the
  // blades').
  const timing = rt.timing as { mainImage: number },
    run = rt.run as { images: number; viewImages: number }
  const firstImage = run.images
  const image = () => {
    clock[0] += 1 / 60
    timing.mainImage++
    // An image counted, as a drawn one is (`advanceImageNumber`): the view's wind moves its image
    // before on, never the branch of an image redone at its number.
    run.images++
    run.viewImages++
    walk[0] += 0.0137
    cam.eye[0] = 24.31 + 2.5 * Math.cos(walk[0]!)
    cam.eye[1] = 8.07 + 0.1 * Math.sin(3 * walk[0]!)
    cam.eye[2] = 30.43 + 2.5 * Math.sin(walk[0]!)
    if (encodeBlades(rt, device, encoder, cam) !== 6) missed++
  }
  image()
  const groups = fake.bindGroups.length,
    buffers = fake.buffers.length
  const bytes = grown(image, [encodeBlades])
  assert.equal(missed, 0, 'drawn at every image')
  assert.equal(fake.bindGroups.length, groups, 'no group made')
  assert.equal(fake.buffers.length, buffers, 'no buffer made')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  assert.ok(run.images - firstImage > SAMPLES, 'every image counted')
  assert.ok(bladeListsBytes(rt.gpu) > 0)
  releaseBladesOfView(rt.gpu)
}

test('an image of the blades, sown and drawn, allocates nothing', () =>
  imagesAllocateNothing(false))

test('an image of the blades drawn with tufts allocates nothing', () => imagesAllocateNothing(true))
