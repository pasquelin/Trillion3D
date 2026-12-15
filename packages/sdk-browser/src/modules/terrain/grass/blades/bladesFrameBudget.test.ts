// The blades' undersides' budget and a still view's redraw (`bladesFrame.ts`): a map drawn a chunk an
// image, a variety that sows nothing making none, a view that draws no blade not drawn again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import { bladesMoving, encodeBlades, groundHeightAt, releaseBladesOfView } from './bladesFrame.ts'
import { camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { passSlot } from './bladesCode.ts'
import { undersideBytes } from './underside.ts'
import { windSpeed, slab, slabSession } from './bladesFrameKit.fixture.ts'

/** `performance.now` made to move on by `step` milliseconds at each read: a map of the undersides
 *  then draws one chunk an image, its budget spent at the first. Given back after `t`. */
function slowClock(t: { after(fn: () => void): void }, step = 2) {
  const now = performance.now
  let at = now.call(performance),
    reads = 0
  performance.now = () => (reads++, (at += step))
  t.after(() => (performance.now = now))
  return { reads: () => reads, restore: () => (performance.now = now) }
}

/** An image of `store`'s blades from the slab's camera, the world's clock still. */
function stillImage(kit: ReturnType<typeof session>) {
  nextImage(kit.rt)
  return encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), camera())
}

// The map of a terrain's undersides is one for every variety that reads it: followed once an image,
// its budget spent once, however many varieties grow on the terrain.
test("two varieties on one terrain spend its undersides' budget once an image", async (t) => {
  const reads = async (varieties: number) => {
    const { store, entry } = grassOn()
    for (let v = 1; v < varieties; v++) store.entries.push({ ...entry, grass: `meadow ${v}` })
    const ground = groundHeightAt(entry.samples, 24, 26)
    const models = [slab(24, 26, ground + 0.1)]
    store.models = () => models
    const kit = session(store)
    windSpeed(kit.rt, 0)
    await ready(kit.device)
    // The slab's surface read: its shape given at the next image.
    stillImage(kit)
    await new Promise((done) => setTimeout(done, 0))
    const clock = slowClock(t)
    stillImage(kit)
    const counted = clock.reads()
    clock.restore()
    releaseBladesOfView(kit.rt.gpu)
    return counted
  }
  assert.equal(await reads(2), await reads(1))
})

// A map of the undersides drawn a budget an image goes on being drawn in a still view, the wind
// still and nothing pushing, until it is whole: the view is drawn again for it.
test('a still view is drawn again while its undersides are not drawn whole', async (t) => {
  const { store, entry } = grassOn()
  const ground = groundHeightAt(entry.samples, 24, 26)
  const models = [slab(24, 26, ground + 0.1)]
  store.models = () => models
  const kit = session(store)
  windSpeed(kit.rt, 0)
  await ready(kit.device)
  stillImage(kit)
  await new Promise((done) => setTimeout(done, 0))
  const clock = slowClock(t)
  stillImage(kit)
  assert.equal(bladesMoving(kit.rt), true, 'its map not drawn whole: drawn again')
  // Filling the map is no motion of the blades': a still image converges meanwhile.
  assert.equal(passSlot.movesBySelf!(kit.rt), false, 'the image still')
  clock.restore()
  for (let image = 0; image < 200 && bladesMoving(kit.rt); image++) stillImage(kit)
  assert.equal(bladesMoving(kit.rt), false, 'drawn whole: at rest')
  releaseBladesOfView(kit.rt.gpu)
})

// A variety that sows nothing holds no map of the undersides: none made for it, though objects
// stand over its terrain.
test('a variety that sows nothing makes no map of the undersides', async () => {
  const { store, entry } = grassOn()
  entry.variety = checkedGrass(
    { layer: 'grass', varieties: [{ blades: {}, density: 0 } as never] },
    [{ name: 'rock' }, { name: 'grass' }],
  ).blades[0] as CheckedBlades
  const ground = groundHeightAt(entry.samples, 24, 26)
  const models = [slab(24, 26, ground + 0.1)]
  store.models = () => models
  const kit = session(store)
  await ready(kit.device)
  stillImage(kit)
  await new Promise((done) => setTimeout(done, 0))
  stillImage(kit)
  assert.equal(undersideBytes(kit.rt.gpu), 0)
  releaseBladesOfView(kit.rt.gpu)
})

// The last object over a terrain gone, its map of the undersides goes at the next image.
test("a terrain's map of the undersides goes with the last object over it", async () => {
  const { rt, store, device } = await slabSession()
  assert.ok(undersideBytes(rt.gpu) > 0)
  store.models = () => []
  stillImage({ rt, device } as ReturnType<typeof session>)
  assert.equal(undersideBytes(rt.gpu), 0)
  releaseBladesOfView(rt.gpu)
})

// A view that draws no blade at an image — a view the lit image does not hold — is drawn again
// for neither a map it no longer follows nor a push field it no longer steps.
test('a view that draws no blade at an image is not drawn again for its blades', async (t) => {
  const { store, entry } = grassOn()
  const ground = groundHeightAt(entry.samples, 24, 26)
  const models = [slab(24, 26, ground + 0.1)]
  store.models = () => models
  const kit = session(store)
  windSpeed(kit.rt, 0)
  await ready(kit.device)
  stillImage(kit)
  await new Promise((done) => setTimeout(done, 0))
  const clock = slowClock(t)
  stillImage(kit)
  clock.restore()
  assert.equal(bladesMoving(kit.rt), true)
  ;(kit.rt.run as { diagnostic: string }).diagnostic = 'wireframe'
  assert.equal(stillImage(kit), 0)
  assert.equal(bladesMoving(kit.rt), false, 'a wireframe view: at rest')
  releaseBladesOfView(kit.rt.gpu)
})
