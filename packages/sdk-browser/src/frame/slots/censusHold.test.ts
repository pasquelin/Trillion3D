// What a census holds still and hears (`censusHold.fixture.ts`): the families asked while it listens,
// and the CPU clock, held at one time until it is put back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { stillClock, trackFamilies } from './censusHold.fixture.ts'

test('the families a census hears are those asked while it listens, by name', async () => {
  const table = {
    one: { get: () => 'one', load: async () => 'one' },
    two: { get: () => 'two', load: async () => 'two' },
    three: { get: () => 'three', load: async () => 'three' },
  }
  const heard = trackFamilies(table)
  assert.equal(table.two.get(), 'two', 'an ask answers as before')
  assert.equal(await table.one.load(), 'one')
  heard.restore()
  table.three.get()
  assert.deepEqual(heard.names(), ['one', 'two'])
})

test('the clock a census holds still reads its time until it is put back', () => {
  const own = Object.getOwnPropertyDescriptor(performance, 'now')
  const restore = stillClock(42)
  assert.deepEqual([performance.now(), performance.now()], [42, 42])
  restore()
  assert.deepEqual(Object.getOwnPropertyDescriptor(performance, 'now'), own)
})
