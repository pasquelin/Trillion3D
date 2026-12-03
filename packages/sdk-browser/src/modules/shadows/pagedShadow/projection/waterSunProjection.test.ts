// The suns' program over the thin water is swapped in (`waterSunProjectionReady`): asked
// before the session's first image, the first image waiting for it, as before; after it — the water
// turned on later — started with no frame held, the water's sun unshadowed by the maps meanwhile,
// and its landing draws the view again: the image never freezes for its compile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
} from '../../../../lighting/deferred/compileLedger.ts'
import { createPagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { waterSunProjectionReady } from './waterSunProjection.ts'

const LIMITS = { limits: { maxStorageBuffersPerShaderStage: 10 } }

/** The program over the water asked once on a fresh device whose session showed its first image or
 *  not: whether it was ready at the ask, whether a frame waited for it right after, whether it
 *  compiled once its compiles settled, and how often its landing told the frame gate. */
async function asked(shown: boolean) {
  const fake = fakeDevice(LIMITS)
  if (shown) noteFirstImage(fake.device)
  const res = createPagedShadowResources(fake.device, { coverMode: 'suns', fullMapCapacity: 7 })
  const gate = { told: 0, resourcesChanged: () => void gate.told++ }
  const ready = waterSunProjectionReady(fake.device, res, gate)
  const held = pipelinesCompiling(fake.device)
  await pipelinesSettled(fake.device)
  await new Promise((settled) => setImmediate(settled))
  return { ready, held, landed: waterSunProjectionReady(fake.device, res, gate), told: gate.told }
}

test("before the session's first image the program over the water is asked, the frames waiting for it", async () => {
  assert.deepEqual(await asked(false), { ready: false, held: true, landed: true, told: 0 })
})

test('after it the program is started with no frame held, and its landing draws the view again', async () => {
  assert.deepEqual(await asked(true), { ready: false, held: false, landed: true, told: 1 })
})
