// What the clouds' shadow maps give back — a light's slot made again or let go, the run's lookups'
// block and stand-in at its release — is retired with the image that may still bind it: none of it
// destroyed before the drain, each once at it. Before, each was destroyed at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'
import { createCloudShadowRun } from './shadowRun.ts'
import { createCloudShadowSlots } from './shadowRunPasses.ts'

const GATE = { resourcesChanged: () => {} }

test("a light's shadow slot given back is retired, each texture and block destroyed once at the drain", () => {
  const { device, destroyed } = fakeDevice()
  const slots = createCloudShadowSlots(device)
  const sizes = [
    { width: 8, height: 8 },
    { width: 4, height: 4 },
  ]
  const slot = slots.slotFor(0, sizes, true)
  const made = [...new Set<object>([...slot.textures, ...slot.whole]), slot.trace, slot.blend]
  slots.release(0)
  assert.equal(made.filter((resource) => destroyed.includes(resource)).length, 0, 'none at once')
  destroyRetired(device)
  for (const resource of made)
    assert.equal(destroyed.filter((gone) => gone === resource).length, 1, 'each once at the drain')
})

test("the shadow maps' run let go retires its lookups' block and its stand-in", () => {
  const { device, destroyed, textures } = fakeDevice()
  const run = createCloudShadowRun(device, () => {}, GATE)
  const standIn = textures.find(({ label }) => label === 'Trillion3D cloud shadow none')!
  run.dispose()
  assert.equal(destroyed.includes(standIn), false, 'not destroyed under an image')
  destroyRetired(device)
  assert.equal(destroyed.includes(standIn), true, 'given back at the drain')
})
