// The light buffer while the lights are off (`WebgpuLightState.lampsOn`): its header counts no
// light, no forward sun, no simple light and no sun, and no simple light's slot goes up — none is read; on again,
// the buffer goes up whole, the store unchanged.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { written } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { createSceneLightStore } from '../../../../../sdk-core/src/scene/light/store.ts'
import type { BasicLightEntry } from '../../../../../sdk-core/src/scene/light/simpleLights.ts'
import { LIGHT_HEADER_FORWARD } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { LIGHT_BUFFER_AT } from './lightBufferLayout.ts'
import {
  createSceneLightContractBuffer,
  createSunRanksBuffer,
  SIMPLE_HEADER_AT,
  uploadSceneLights,
} from './lightBuffer.ts'
import { createWebgpuLightState } from './lights.ts'

/** A store of one sun and one simple light, its buffers made on the kit's device. */
function lit() {
  const gpu = fakeDevice()
  const store = createSceneLightStore()
  store.add({
    id: 'sun',
    kind: 'directional',
    direction: [0, -1, 0],
    color: [1, 1, 1],
    castsShadow: false,
  })
  store.simple.set([{ position: [0, 1, 0], radius: 2, color: [1, 1, 1] }])
  const lights = createWebgpuLightState(store)
  lights.buffer = createSceneLightContractBuffer(gpu.device, store)
  lights.sunRanks = createSunRanksBuffer(gpu.device, store)
  const writes = () => gpu.writes.filter(({ buffer }) => buffer === lights.buffer)
  return { gpu, lights, writes }
}

test('the lights off: the buffer counts none, and no simple light goes up; on again, all go up', () => {
  const { gpu, lights, writes } = lit()
  // Turned as `followLamps` turns them: the buffer written again whole.
  lights.lampsOn = false
  lights.uploadedEpoch = -1
  uploadSceneLights(gpu.device, lights)
  const at = (offset: number) => writes().filter((write) => write.offset === offset)
  const header = written(at(0).at(-1)!)
  assert.equal(header[0], 0, 'no light counted')
  assert.equal(header[LIGHT_HEADER_FORWARD], 0, 'no forward sun')
  assert.equal(written(at(SIMPLE_HEADER_AT).at(-1)!)[0], 0, 'no simple light counted')
  const ranks = gpu.writes.filter(({ buffer }) => buffer === lights.sunRanks).at(-1)!
  assert.equal(written(ranks)[0], 0, 'no sun ranked')
  // The store's slots go up at the first, the simple lights' after them.
  const slots = LIGHT_BUFFER_AT.items
  assert.equal(
    writes().filter((write) => write.offset >= slots).length,
    0,
    "no slot written, the store's nor a simple light's",
  )
  lights.lampsOn = true
  lights.uploadedEpoch = -1
  uploadSceneLights(gpu.device, lights)
  assert.equal(written(at(SIMPLE_HEADER_AT).at(-1)!)[0], 1, 'on again: counted')
  assert.ok(
    writes().some((write) => write.offset > slots),
    "on again: the simple light's slot written",
  )
})

test('simple lights taken away: the light buffer goes back to the size it had without any', () => {
  const { gpu, lights } = lit()
  const { store } = lights
  store.setSimpleLights([])
  uploadSceneLights(gpu.device, lights)
  const bare = lights.buffer!.size
  const entry = { position: [0, 1, 0], radius: 2, color: [1, 1, 1] } satisfies BasicLightEntry
  store.setSimpleLights(Array.from({ length: 200 }, () => entry))
  uploadSceneLights(gpu.device, lights)
  assert.ok(lights.buffer!.size > bare, 'grown for them')
  store.setSimpleLights([])
  uploadSceneLights(gpu.device, lights)
  assert.equal(lights.buffer!.size, bare)
})
