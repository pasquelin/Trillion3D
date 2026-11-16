// The stand-ins the screen probes' kernels bind (`createStandIns`): no radiance cache is the engine's
// one stand-in of it (`noRadianceCache`), which the reflections' forward programs bind too, beside
// lobes of the store's own; a stand-in made again for another format retires the one before — an
// image still encoded may bind it —, where it was destroyed at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired, openEncoder } from '../../../gpu/core/frameRetire.ts'
import { createStandIns, noRadianceCache } from './standIns.ts'

const LOBES = 'Trillion3D empty radiance cache lobes'

test('no radiance cache is one stand-in for every store and the reflections, the lobes each store’s own', () => {
  const { device, destroyed } = fakeDevice()
  const first = createStandIns(),
    second = createStandIns()
  const a = first.cache(device, 'r32uint'),
    b = second.cache(device, 'r32uint')
  const shared = noRadianceCache(device, 'r32uint')
  assert.deepEqual(
    [a.final, a.raw, a.sky, b.final, b.raw, b.sky],
    [shared.final, shared.raw, shared.sky, shared.final, shared.raw, shared.sky],
  )
  assert.notEqual(a.pdf, b.pdf)
  first.dispose()
  assert.deepEqual(
    destroyed.map((resource) => resource.label),
    [LOBES],
    'the store gives back its lobes alone: the stand-in is the tenure’s',
  )
})

test('a stand-in made again for another format retires the one before until the image encoded is submitted', () => {
  const { device, destroyed } = fakeDevice()
  const stands = createStandIns()
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  const before = stands.cache(device, 'r32uint')
  assert.notEqual(stands.cache(device, 'rgba16float').pdf, before.pdf, 'made again')
  destroyRetired(device)
  assert.equal(destroyed.length, 0, 'the open image may bind it')
  destroyRetired(device, encoder)
  assert.deepEqual(
    destroyed.map((resource) => resource.label),
    [LOBES],
  )
})
