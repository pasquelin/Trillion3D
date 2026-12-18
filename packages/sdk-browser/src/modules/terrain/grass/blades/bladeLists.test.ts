// A view's lists of blades, one a variety: made at the first ask, found again, sized from the
// variety's own values; let go by the view's sweep when an image did not sow them, at once on a
// replaced device, and all with the view, their bytes counted out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  BLADE_LISTS_BYTES,
  BLADE_RECORDS_SHRINK_IMAGES,
  bladeListsBytes,
  bladeRecordsLimit,
  bladeRecordsRoom,
  bladeSeedValuesOf,
  ensureBladeLists,
  releaseBladeListsView,
  sweepBladeLists,
} from './bladeLists.ts'
import { BLADE_RECORDS_MOST, BLADE_ROOM_STEP, bladeRecordsFor } from './seed.ts'
import { BLADE_RECORD_BYTES } from './seedWgsl.ts'

/** The values of `key` written as a seeding of `across` cells a ring's radius would write them. */
function written(gpu: object, key: object, across: number) {
  const values = bladeSeedValuesOf(gpu, key)
  const records = bladeRecordsFor(across)
  values.ranges[1] = records / 2
  values.ranges[2] = (3 * records) / 4
  values.ranges[3] = records
  values.ditherEnd = records
  values.rings = 2
  values.tileSide = 5
  return values
}

test('a variety not sown at an image is let go by the sweep, the others kept, their bytes counted out', () => {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice,
    gpu = {},
    a = {},
    b = {}
  const values = written(gpu, a, 100)
  const first = ensureBladeLists(device, gpu, a)
  written(gpu, b, 100)
  ensureBladeLists(device, gpu, b)
  sweepBladeLists(gpu)
  assert.equal(bladeSeedValuesOf(gpu, a), values, 'the values found again')
  assert.equal(ensureBladeLists(device, gpu, a), first, 'the lists found again')
  const one = BLADE_LISTS_BYTES + first.tiles.size + first.records.size
  assert.equal(first.records.size, BLADE_RECORD_BYTES * bladeRecordsRoom(bladeRecordsFor(100)))
  // An image that sows `a` alone: `b`'s lists retired, its values forgotten.
  sweepBladeLists(gpu)
  assert.equal(bladeListsBytes(gpu), one)
  assert.notEqual(written(gpu, b, 100), values)
  // An image that asks `a`'s values but finds none to sow: its lists go, its values stay.
  bladeSeedValuesOf(gpu, a)
  sweepBladeLists(gpu)
  assert.equal(bladeListsBytes(gpu), 0)
  assert.equal(bladeSeedValuesOf(gpu, a), values)
  assert.notEqual(ensureBladeLists(device, gpu, a), first, 'sown again, made anew')
  assert.equal(releaseBladeListsView(gpu), true)
  assert.equal(bladeListsBytes(gpu), 0)
})

test("a variety's fields changed image after image hold one set of lists under its key", () => {
  const device = fakeDevice().device as unknown as GPUDevice,
    gpu = {},
    entry = {}
  for (let image = 0; image < 50; image++) {
    written(gpu, entry, 100 + image)
    ensureBladeLists(device, gpu, entry)
    sweepBladeLists(gpu)
  }
  const lists = ensureBladeLists(device, gpu, entry)
  assert.equal(bladeListsBytes(gpu), BLADE_LISTS_BYTES + lists.tiles.size + lists.records.size)
  releaseBladeListsView(gpu)
})

test('the records grow with the rings, never past the most the rings hold', () => {
  const device = fakeDevice().device as unknown as GPUDevice,
    gpu = {},
    key = {}
  written(gpu, key, 300)
  const small = ensureBladeLists(device, gpu, key).records
  written(gpu, key, 600)
  const large = ensureBladeLists(device, gpu, key).records
  assert.notEqual(large, small)
  assert.ok(large.size <= BLADE_RECORD_BYTES * BLADE_RECORDS_MOST, `${large.size} bytes`)
  assert.ok(large.size >= BLADE_RECORD_BYTES * bladeRecordsFor(600))
  written(gpu, key, 400)
  assert.equal(ensureBladeLists(device, gpu, key).records, large, 'fewer: the same kept')
  releaseBladeListsView(gpu)
})

test('lists made on a replaced device are destroyed at once and made again', () => {
  const old = fakeDevice(),
    gpu = {},
    key = {}
  written(gpu, key, 100)
  const first = ensureBladeLists(old.device as unknown as GPUDevice, gpu, key)
  const next = fakeDevice().device as unknown as GPUDevice
  const lists = ensureBladeLists(next, gpu, key)
  assert.notEqual(lists, first)
  assert.equal(lists.device, next)
  for (const buffer of [
    first.uniform.buffer,
    first.tiles,
    first.counters,
    first.records,
    first.args,
  ])
    assert.ok(old.destroyed.includes(buffer as never), buffer.label)
  releaseBladeListsView(gpu)
})

test('the records follow the need, up and down: grown to it and a quarter, shrunk once under half of them a while, never back and forth', () => {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice,
    gpu = {},
    key = {}
  const size = (across: number) => BLADE_RECORD_BYTES * bladeRecordsRoom(bladeRecordsFor(across))
  written(gpu, key, 600)
  const large = ensureBladeLists(device, gpu, key).records
  assert.equal(large.size, size(600), 'its need and a quarter, not twice what it held')
  // One image of a large need after a small one grows to it, not to the most.
  written(gpu, key, 200)
  for (let image = 1; image < BLADE_RECORDS_SHRINK_IMAGES; image++)
    assert.equal(ensureBladeLists(device, gpu, key).records, large, `image ${image}: kept`)
  const small = ensureBladeLists(device, gpu, key).records
  assert.notEqual(small, large, 'shrunk once the need stayed under half')
  assert.equal(small.size, size(200))
  // A need moving within the band holds the buffer.
  for (const across of [180, 210, 220, 160, 200]) {
    written(gpu, key, across)
    for (let image = 0; image < 2 * BLADE_RECORDS_SHRINK_IMAGES; image++)
      assert.equal(ensureBladeLists(device, gpu, key).records, small, `${across}: held`)
  }
  written(gpu, key, 600)
  assert.equal(ensureBladeLists(device, gpu, key).records.size, size(600), 'grown again')
  releaseBladeListsView(gpu)
})

test("WebGPU's least storage binding, 128 MiB, holds the most records a variety's ranges ask: no blade left out", () => {
  const binding = 2 ** 27,
    fake = fakeDevice({ limits: { maxStorageBufferBindingSize: binding, maxBufferSize: binding } })
  assert.ok(BLADE_RECORD_BYTES * BLADE_RECORDS_MOST <= binding)
  assert.equal(bladeRecordsLimit(fake.device as unknown as GPUDevice), BLADE_RECORDS_MOST)
})

test('the records never pass what one binding holds: the ranges share it out, in order, and the buffer is made once', () => {
  // A binding under the most the ranges ask at their widest.
  const binding = 2 ** 26,
    fake = fakeDevice({ limits: { maxStorageBufferBindingSize: binding } }),
    device = fake.device as unknown as GPUDevice,
    gpu = {},
    key = {}
  const room = bladeRecordsLimit(device)
  assert.ok(BLADE_RECORD_BYTES * BLADE_RECORDS_MOST > binding, 'the widest ranges pass it')
  assert.ok(room * BLADE_RECORD_BYTES <= binding && room < BLADE_RECORDS_MOST)
  assert.equal(room % BLADE_ROOM_STEP, 0)
  const values = bladeSeedValuesOf(gpu, key),
    asked = [0, BLADE_RECORDS_MOST / 3, BLADE_RECORDS_MOST / 2, (2 * BLADE_RECORDS_MOST) / 3]
  let records: GPUBuffer | undefined
  for (let image = 0; image < 4; image++) {
    for (let r = 0; r < 4; r++) values.ranges[r] = asked[r]!
    values.ditherEnd = BLADE_RECORDS_MOST
    values.rings = 2
    values.tileSide = 5
    const lists = ensureBladeLists(device, gpu, key)
    if (records) assert.equal(lists.records, records, `image ${image}: the same buffer`)
    records = lists.records
    assert.ok(records.size <= binding, `${records.size} bytes`)
    assert.equal(
      values.ditherEnd,
      records.size / BLADE_RECORD_BYTES,
      'the fifth range ends at the room',
    )
    for (let r = 0; r < 4; r++) {
      const end = r < 3 ? values.ranges[r + 1]! : values.ditherEnd
      assert.ok(values.ranges[r]! <= end, `range ${r} in order`)
      // Each range keeps its share of the whole, to a record.
      const share = (end - values.ranges[r]!) / values.ditherEnd,
        wanted = ((r < 3 ? asked[r + 1]! : BLADE_RECORDS_MOST) - asked[r]!) / BLADE_RECORDS_MOST
      assert.ok(Math.abs(share - wanted) < 1e-5, `range ${r}: ${share} for ${wanted}`)
    }
  }
  // A need the buffer holds leaves the ranges as written.
  values.ranges[1] = 1000
  values.ranges[2] = 1500
  values.ranges[3] = 2000
  values.ditherEnd = 2500
  ensureBladeLists(device, gpu, key)
  assert.deepEqual([...values.ranges, values.ditherEnd], [0, 1000, 1500, 2000, 2500])
  releaseBladeListsView(gpu)
})
