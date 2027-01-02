// A join whose pages fit the room the pool's buffer holds, the pool holding the catalogue before and
// after, moves no page: the allocator takes the new homes in place (`resize.ts`, `placement.ts`,
// `grow`), its cost the pages joined, never the pages held. Laid out anew at each join, every
// streaming page held was placed again: a scene whose meshes land one after the other — a terrain's
// ~1800 levels (a-meadow-in-the-wind, #1677) — spent a third of the main thread so while it loaded.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createGpuPageCache } from './pages.ts'
import { pageHomes } from './homes.ts'
import type { PageUnitsOf } from './homes.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'

const LIMITS = { maxBufferSize: 1 << 22, maxStorageBufferBindingSize: 1 << 22 }
const source = { read: async () => new Uint8Array(8).fill(7) }
/** The streaming pages held, each 8 bytes, and those that join one at a time. */
const HELD = 256,
  JOINS = 8,
  WIDE = 8,
  MOST = 4 * (HELD + JOINS) * WIDE

test('a join that fits the room moves no page and places none held again', async (t) => {
  const { device, buffers } = fakeDevice({ limits: LIMITS })
  const units = Array.from({ length: HELD }, (_, k) => `u${k}`)
  const homes = pageHomes(new Map(units.map((unit) => [unit, WIDE])))
  // Each address its own streaming page, the reads counted: what a layout asks of each page.
  let asked = 0
  const unitsOf: PageUnitsOf = (address) => (asked++, { unit: address, offset: 0 })
  const cache = createGpuPageCache(device, source, {
    pageBytes: WIDE,
    slots: HELD,
    homes,
    units: unitsOf,
  })
  for (const unit of units) await cache.load(unit)
  // The first join grows the buffer into its room; the next ones land there.
  await cache.resize(
    HELD + 1,
    { pageBytes: WIDE, widths: new Map([['j0', WIDE]]) },
    undefined,
    MOST,
  )
  await cache.load('j0')
  const offsets = new Map(units.map((unit) => [unit, cache.get(unit)!.offset]))
  const buffer = cache.buffer,
    made = buffers.length
  // The widest table walked whole by a join: every home was copied at each (#1606).
  const walk = Map.prototype[Symbol.iterator]
  let walked = 0
  Map.prototype[Symbol.iterator] = function (this: Map<unknown, unknown>) {
    walked = Math.max(walked, this.size)
    return walk.call(this)
  }
  t.after(() => void (Map.prototype[Symbol.iterator] = walk))
  for (let k = 1; k < JOINS; k++) {
    asked = 0
    const grown = { pageBytes: WIDE, widths: new Map([[`j${k}`, WIDE]]) }
    assert.deepEqual(await cache.resize(HELD + 1 + k, grown, undefined, MOST), [])
    assert.ok(asked <= JOINS, `join ${k}: ${asked} pages read for one joined, ${HELD} held`)
    assert.ok(walked <= 1, `join ${k}: a table of ${walked} walked`)
    await cache.load(`j${k}`)
  }
  // Another placement of a mesh the pool holds brings no page: nothing is placed again either.
  asked = 0
  const none = { pageBytes: WIDE, widths: new Map<string, number>() }
  assert.deepEqual(await cache.resize(HELD + JOINS, none, undefined, MOST), [])
  assert.ok(asked <= JOINS, `${asked} pages read for none joined`)
  Map.prototype[Symbol.iterator] = walk
  assert.equal(cache.buffer, buffer, 'the buffer kept')
  assert.equal(buffers.length, made, 'no buffer made')
  for (const [unit, offset] of offsets) assert.equal(cache.get(unit)!.offset, offset, unit)
  // Each page joined lies at its home, apart from every other.
  const placed = [...units, ...Array.from({ length: JOINS }, (_, k) => `j${k}`)].map(
    (key) => cache.get(key)!.offset,
  )
  assert.equal(new Set(placed).size, placed.length, 'every page at a place of its own')
  assert.equal(cache.stats().slots, HELD + JOINS)
})
