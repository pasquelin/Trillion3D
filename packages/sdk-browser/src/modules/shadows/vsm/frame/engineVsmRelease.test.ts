// A shadow set given back (`destroyEngineVsm`) is retired whole: the frame under way, or one that
// holds its submit for its slot, may still name any of its members — its maps and tables, its
// passes' state, its mask, its mask denoise, its ids and readbacks —, so none is destroyed while an
// encoder open at the release is left, and every one, once, when it is gone. Its bytes count as
// room on the budget from the release to that end: what replaces it is admitted meanwhile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../../tests/kit/fakeDevice/globals.ts'
import { destroyRetired } from '../../../../gpu/core/frameRetire.ts'
import { opened } from '../../../../gpu/core/frameRetire.fixture.ts'
import { installGpuDeviceLedger } from '../../../../gpu/core/deviceLedger.ts'
import { MIB } from '../../../../../../math/src/constants.ts'
import { createEngineVsm } from './engineVsm.ts'
import { destroyEngineVsm } from '../../../../lighting/shadows/vsm/frame/vsmRelease.ts'
import { engineVsmBytes } from '../../../../lighting/shadows/vsm/frame/vsmStats.ts'
import { ensureMasks } from '../../../../lighting/shadows/vsm/frame/vsmMask.ts'
import { SIZE, filteredLayer } from './denoisedLayer.fixture.ts'

installGpuGlobals()

test('a shadow set given back waits, every member of it, for the frame holding its submit, then goes whole, each once', async () => {
  const fake = fakeDevice({ limits: { maxStorageBufferBindingSize: 128 * MIB } })
  const vsm = createEngineVsm(fake.device, { coverMode: 'suns', fullMapCapacity: 127 }, () => '')
  const needs = { suns: 1, onePass: false, localLights: 0, perLightLayers: 1 }
  ensureMasks(fake.device, vsm, SIZE, SIZE, needs)
  await filteredLayer(SIZE, fake, vsm)
  // The set's members, live: every shadow resource made (`vsm.`) — the fixture's own layer is none.
  const made = [...fake.buffers, ...fake.textures] as unknown as (GPUBuffer | GPUTexture)[]
  const members = made.filter(
    (resource) => resource.label?.startsWith('vsm.') && !fake.destroyed.includes(resource),
  )
  const labels = members.map(({ label }) => label)
  for (const label of ['vsm.engine.lightIds', 'vsm.engine.sunMask', 'vsm.denoise.params'])
    assert.ok(labels.includes(label), `${label} is a member`)
  const times = (resource: object) => fake.destroyed.filter((gone) => gone === resource).length
  const holding = opened(fake.device)
  destroyEngineVsm(vsm)
  destroyRetired(fake.device)
  assert.deepEqual(
    members.filter((resource) => times(resource)).map(({ label }) => label),
    [],
    'none destroyed while the frame holding its submit is open',
  )
  destroyRetired(fake.device, holding)
  assert.deepEqual(
    members.filter((resource) => times(resource) !== 1).map(({ label }) => label),
    [],
    'each destroyed once, its submit gone',
  )
})

test('a shadow set given back counts as room on the budget from its release, and no longer once it is gone', () => {
  const fake = fakeDevice({ limits: { maxStorageBufferBindingSize: 128 * MIB } })
  let limit = 2 ** 40
  const ledger = installGpuDeviceLedger(fake.device, { limit: () => limit })
  const vsm = createEngineVsm(fake.device, { coverMode: 'suns', fullMapCapacity: 127 }, () => '')
  // The budget full: what replaces the set fits only in the room its release gives.
  limit = ledger.bytes
  const holding = opened(fake.device)
  destroyEngineVsm(vsm)
  assert.equal(ledger.room, engineVsmBytes(vsm), 'the set retired counts as room')
  const usage = GPUBufferUsage.STORAGE
  fake.device.createBuffer({ label: 'vsm.replacement', size: 256, usage })
  destroyRetired(fake.device, holding)
  assert.equal(ledger.room, limit - ledger.bytes, 'its credit leaves with its bytes')
})
