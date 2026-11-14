// A pool that holds the catalogue at its homes grows its buffer into the bytes its rule holds it to
// (`resize.ts`, `bufferBytes`): twice its bytes at least, so the pages the joins bring land in the
// room the last growth left — the buffer kept, nothing copied — and the pool is laid out anew a
// logarithmic number of times however many join; a rule that holds it to fewer bytes gives the room
// back. `resizedBytes` answers the buffer a resize lays the pool in. Where the buffer was exactly the
// homes, every join made a buffer and copied the whole pool into it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createGpuPageCache } from './pages.ts'
import { pageHomes } from './homes.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'

const LIMITS = { maxBufferSize: 1 << 20, maxStorageBufferBindingSize: 1 << 20 }
const source = { read: async () => new Uint8Array(8).fill(7) }
/** The joins, each a streaming page of 8 bytes; the bytes the pool's rule holds it to: 64 slots of
 *  the widest page, 40 bytes. */
const JOINS = 32,
  WIDE = 40,
  MOST = 64 * WIDE

test('pages joining a pool that holds the catalogue land in the room its last growth left', async () => {
  const { device, buffers } = fakeDevice({ limits: LIMITS })
  const homes = pageHomes(
    new Map([
      ['a', 8],
      ['b', 8],
    ]),
  )
  const cache = createGpuPageCache(device, source, { pageBytes: WIDE, slots: 2, homes })
  const made = () => buffers.filter(({ label }) => label === 'Trillion3D geometry page cache')
  const opened = made().length
  for (let k = 0; k < JOINS; k++) {
    const grown = { pageBytes: WIDE, widths: new Map([[`j${k}`, 8]]) },
      slots = 3 + k,
      homeBytes = 8 * slots
    const held = cache.buffer.size,
      asked = cache.resizedBytes(slots, grown, undefined, MOST)
    assert.deepEqual(await cache.resize(slots, grown, undefined, MOST), [])
    assert.equal(cache.buffer.size, asked, `join ${k}: the buffer resizedBytes answered`)
    assert.ok(cache.buffer.size >= homeBytes, `join ${k}: the homes fit`)
    if (homeBytes <= held) assert.equal(cache.buffer.size, held, `join ${k}: the buffer kept`)
    else assert.ok(cache.buffer.size >= 2 * held, `join ${k}: grown to twice it at least`)
  }
  const grew = made().length - opened
  assert.ok(grew <= Math.log2(JOINS) + 1, `${grew} buffers made for ${JOINS} joins`)
  // Held to the homes alone, the pool gives back the room it grew.
  const slots = 2 + JOINS
  await cache.resize(slots, undefined, undefined, 8 * slots)
  assert.equal(cache.buffer.size, 8 * slots, 'the homes alone')
})
