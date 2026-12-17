// The blades' shadows across devices and images (`shadowPass.ts`): lists and dispatch made on a
// replaced device destroyed at once and made again; an image names none of what it cast once done.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { releaseBladeListsView } from './bladeLists.ts'
import { collectUntil } from '../../../../../../sdk-core/src/runtime/collect.fixture.ts'
import {
  encodeBladeShadows,
  ensureBladeShadowLists,
  releaseBladeShadowDispatch,
} from './shadowPass.ts'
import { kit, phasesArgsOf } from './shadowPass.fixture.ts'

test('lists made on a replaced device are destroyed at once and made again', async () => {
  const { fake, device, gpu, key } = await kit()
  const first = ensureBladeShadowLists(device, gpu, key)
  const next = fakeDevice().device as unknown as GPUDevice
  const lists = ensureBladeShadowLists(next, gpu, key)
  assert.notEqual(lists, first)
  for (const buffer of [first.seed.buffer, first.shade.buffer, first.items, first.counters])
    assert.ok(fake.destroyed.includes(buffer as never), buffer.label)
  releaseBladeListsView(gpu)
})

test("the pages' dispatch of a replaced device is destroyed at once, and made again at the next cast", async () => {
  const { fake, device, gpu, res, variety, image, key } = await kit()
  const cast = () =>
    encodeBladeShadows(
      device,
      device.createCommandEncoder(),
      gpu,
      res,
      image,
      [{ key, variety }],
      1,
    )
  assert.equal(releaseBladeShadowDispatch(device, true), false, 'none made yet')
  cast()
  const first = phasesArgsOf(fake)
  assert.equal(releaseBladeShadowDispatch(device, true), true)
  assert.ok(fake.destroyed.includes(first as never), 'destroyed now')
  assert.equal(releaseBladeShadowDispatch(device, true), false, 'forgotten')
  cast()
  const dispatches = fake.buffers.filter(({ label }) => label?.endsWith("shadow pages' dispatch"))
  assert.equal(dispatches.length, 2, 'made again')
  releaseBladeShadowDispatch(device, true)
  releaseBladeListsView(gpu)
})

test('an image of shadows names none of its maps, varieties nor image once cast', async () => {
  const { device, gpu, key } = await kit()
  // The maps, the variety and the image made apart, held by nothing of the test once cast.
  const held = await (async () => {
    const { res, variety, image } = await kit()
    encodeBladeShadows(
      device,
      device.createCommandEncoder(),
      gpu,
      res,
      image,
      [{ key, variety }],
      1,
    )
    return [new WeakRef(res), new WeakRef(variety), new WeakRef(image)]
  })()
  releaseBladeListsView(gpu)
  assert.ok(await collectUntil(() => held.every((ref) => !ref.deref())), 'let go')
})
