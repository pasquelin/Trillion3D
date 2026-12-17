// The blades of an image in motion (`bladesFrame.ts`): the wind advances by the world's clock alone,
// a pusher is read at the world's speed whatever the view, and an image whose grass neither the wind
// nor a push moves is still.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { bladesMoveBySelf, bladesMoving, encodeBlades, releaseBladesOfView } from './bladesFrame.ts'
import { localHeight } from '../../ground.ts'
import { camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { passSlot } from './bladesCode.ts'
import { ensurePushField } from './pushers.ts'
import { PUSH_UPDATE } from './pushWgsl.ts'
import { createPresentClasses } from '../../../../gpu/core/presentClasses.ts'
import { servedFamily } from '../../../../frame/slots/passSlot.fixture.ts'
import { imageMovers } from '../../../../post/taa/velocityFrame.ts'
import { windSpeed } from './bladesFrameKit.fixture.ts'

/** A grass's view drawn, then drawn again half a second of the world's clock later: the wind blew
 *  between. */
async function windBlown() {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const cam = camera()
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  clock[0] += 0.5
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  return { device, rt, clock, cam }
}

test('the wind moves the blades only while the world’s clock runs and the air moves', async () => {
  const { device, rt, clock, cam } = await windBlown()
  assert.equal(bladesMoving(rt), true, 'the clock ran, the wind blows')
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoving(rt), false, 'paused: the image before stands as this one')
  // The wind falls to nothing: the image it falls at carries the blades back up, the next stands.
  windSpeed(rt, 0)
  clock[0] += 0.5
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoving(rt), true, 'the wind fell: the blades stand back up')
  clock[0] += 0.5
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoving(rt), false, 'still air moves nothing')
})

test('an image redone at its number keeps the wind of the image last shown: its blades still move by themselves', async () => {
  const { device, rt, cam } = await windBlown()
  assert.equal(bladesMoveBySelf(rt), true)
  // Judged not drawn and done again: a frame more, no image counted, the world's wind unmoved.
  ;(rt.run as { frame: number }).frame++
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoveBySelf(rt), true, 'redone: its wind still moves it')
  assert.equal(bladesMoving(rt), true, 'a quiet view drawn again')
  releaseBladesOfView(rt.gpu)
})

test('two views of one image read a pusher at one speed: the image of the world, never the view', async () => {
  const { store, entry } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const node = new Group()
  node.position.set(24, localHeight(entry.samples, 24, 26) + 0.2, 26)
  node.updateWorldMatrix(true, false)
  entry.pushers.add(node, { radius: 0.5 })
  const cam = camera()
  const aside = { ...rt.gpu, viewKey: {} }
  const besides = { ...rt, gpu: aside } as unknown as WebgpuPagesRuntime
  const speed = (gpu: object) => {
    const f = ensurePushField(device, gpu).update.words.f
    return f[PUSH_UPDATE.at.pushers + 4]!
  }
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  encodeBlades(besides, device, device.createCommandEncoder(), cam)
  // A tenth of a second of the world's clock, the node half a metre on along x.
  clock[0] += 0.1
  node.position.x += 0.5
  node.updateWorldMatrix(true, false)
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  // Each view drawn moves the session's image number on (`advanceImageNumber`), not the world's.
  ;(rt.run as { frame: number }).frame++
  encodeBlades(besides, device, device.createCommandEncoder(), cam)
  assert.ok(Math.abs(speed(rt.gpu) - 5) < 1e-3, `the main view: ${speed(rt.gpu)} m/s`)
  assert.ok(Math.abs(speed(aside) - 5) < 1e-3, `the view beside: ${speed(aside)} m/s`)
})

// An image whose world grows blades is still where they are: the wind standing and no push
// relaxing, the velocity stage judges it moving by the camera alone (`imageMovers`, by the row's
// `movesBySelf`); the wind blowing on the world's clock, it moves by itself.
test('grass with no wind nor pusher leaves the image still; the wind blowing, it moves by itself', async (t) => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  ;(rt as { vis: { drawnClasses: unknown } }).vis.drawnClasses = createPresentClasses()
  const served = servedFamily('grassBlades', async () => ({ passSlot }))
  served.open()
  t.after(served.restore)
  await served.demand.load()
  await ready(device)
  const cam = camera()
  windSpeed(rt, 0)
  for (let image = 0; image < 3; image++) {
    clock[0] += 1 / 60
    nextImage(rt)
    encodeBlades(rt, device, device.createCommandEncoder(), cam)
    assert.equal(imageMovers(rt, false), false, `still air, image ${image}: the camera alone`)
  }
  windSpeed(rt, 3)
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(imageMovers(rt, false), true, 'the wind blows: the blades move by themselves')
})
