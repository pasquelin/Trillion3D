// What the blades of an image hold and give back (`bladesFrame.ts`): a grass that ends gives its
// clipmap back, a variety let go its lists, a view released everything; a terrain's height range
// follows its writes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../../../math/src/sequence/lists.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import { groundClipmapBytes } from './groundClipmap.ts'
import { bladeListsBytes } from './bladeLists.ts'
import { encodeBlades, groundRange, releaseBladesOfView } from './bladesFrame.ts'
import { localHeight } from '../../ground.ts'
import { camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { passSlot } from './bladesCode.ts'

test("a grass that ends gives its terrain's clipmap back; a view released, every byte of the blades'", async () => {
  const { store } = grassOn()
  const other = grassOn(hillsTerrain(1.5, 2)).entry
  store.entries.push(other)
  store.revision++
  const { device, rt } = session(store)
  await ready(device)
  encodeBlades(rt, device, device.createCommandEncoder(), camera())
  const two = groundClipmapBytes(rt.gpu)
  assert.ok(two > 0 && bladeListsBytes(rt.gpu) > 0)
  // The second grass ends: its terrain's clipmap goes at the next image, the first's stays.
  store.entries.pop()
  store.revision++
  encodeBlades(rt, device, device.createCommandEncoder(), camera())
  assert.equal(groundClipmapBytes(rt.gpu), two / 2)
  passSlot.releaseView!(rt.gpu)
  assert.equal(groundClipmapBytes(rt.gpu), 0)
  assert.equal(bladeListsBytes(rt.gpu), 0)
  assert.equal(releaseBladesOfView(rt.gpu), false, 'nothing left')
})

test("a variety let go gives its lists back at the next image, not at the view's end", async () => {
  const { store } = grassOn()
  const other = grassOn(hillsTerrain(1.5, 2)).entry
  store.entries.push(other)
  store.revision++
  const { device, rt } = session(store)
  await ready(device)
  encodeBlades(rt, device, device.createCommandEncoder(), camera())
  const both = bladeListsBytes(rt.gpu)
  store.entries.pop()
  store.revision++
  encodeBlades(rt, device, device.createCommandEncoder(), camera())
  const one = bladeListsBytes(rt.gpu)
  assert.ok(one > 0 && one < both, `${one} bytes held of ${both}`)
  releaseBladesOfView(rt.gpu)
})

test('a world that grows no blade any more gives back at its next image all its view held', async () => {
  const { store } = grassOn()
  const { device, rt } = session(store)
  await ready(device)
  encodeBlades(rt, device, device.createCommandEncoder(), camera())
  assert.ok(bladeListsBytes(rt.gpu) > 0 && groundClipmapBytes(rt.gpu) > 0)
  // Its last grass ends, the module still on: the frames go on calling the row.
  store.entries.length = 0
  store.revision++
  assert.equal(encodeBlades(rt, device, device.createCommandEncoder(), camera()), 0)
  assert.equal(bladeListsBytes(rt.gpu), 0, 'its lists')
  assert.equal(groundClipmapBytes(rt.gpu), 0, 'its clipmaps')
  assert.equal(releaseBladesOfView(rt.gpu), false, 'nothing left')
})

test("a terrain's height range follows its writes, its height read between its samples", () => {
  const data = hillsTerrain(1.5, 2)
  const [low, high] = groundRange(data)
  assert.equal(low, minOf(data.heights))
  assert.equal(high, maxOf(data.heights))
  data.heights[0] = 500
  data.revisions[0]!++
  data.revision++
  assert.equal(groundRange(data)[1], 500)
  const q = data.grid.quad
  assert.equal(localHeight(data, 0, 0), 500)
  const mid = localHeight(data, q / 2, 0)
  assert.ok(Math.abs(mid - (500 + data.heights[1]!) / 2) < 1e-4)
})

// A variety whose height layer changes reads another clipmap of its terrain: the one it left, which
// no variety asks any more, goes at the image that follows the change, the terrain's grass still on.
test("a terrain's clipmap no variety asks any more goes, its grass still growing", async () => {
  const { store, entry } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const cam = camera()
  const image = () => {
    clock[0] += 1 / 60
    nextImage(rt)
    encodeBlades(rt, device, device.createCommandEncoder(), cam)
  }
  image()
  const one = groundClipmapBytes(rt.gpu)
  assert.ok(one > 0)
  entry.variety = { ...entry.variety, blades: { ...entry.variety.blades, heightLayer: 0 } }
  store.revision++
  image()
  assert.equal(groundClipmapBytes(rt.gpu), one, 'the height layer left: its clipmap let go')
  ;(entry as { layer: number }).layer = 0
  store.revision++
  image()
  assert.equal(groundClipmapBytes(rt.gpu), one, 'the layer left: its clipmap let go')
})
