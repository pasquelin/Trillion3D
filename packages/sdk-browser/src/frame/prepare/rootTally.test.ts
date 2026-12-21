// The root pages counted as they change (`createRootTally`) ask the root region a walk of them asks
// (`rootRegionOf`), joins and leaves mixed: what each join of a city reads without walking them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRootTally, rootRegionOf } from './rootCover.ts'

/** Six streaming pages, two addresses each, each wider than the one before. */
const census = {
  units: new Map(
    Array.from({ length: 12 }, (_, at) => [`p${at}`, { unit: `u${at >> 1}`, offset: 0 }]),
  ),
  unitWidths: new Map(Array.from({ length: 6 }, (_, at) => [`u${at}`, 100 * (at + 1)])),
}

test('the root pages counted as they change ask the region a walk of them asks', () => {
  const cover = new Set(['p0', 'p1']),
    roots = new Set(['p0', 'p1', 'p2'])
  const tally = createRootTally(census, cover, roots)
  const same = (why: string) =>
    assert.deepEqual(tally.region(), rootRegionOf(census, cover, roots), why)
  same('as opened')
  for (const address of ['p3', 'p10', 'p11']) {
    roots.add(address)
    tally.root(address)
  }
  same('HLOD root pages joined')
  for (const address of ['p4', 'p0']) {
    cover.add(address)
    roots.add(address)
    tally.cover(address)
  }
  same('cover pages joined, one already there')
  for (const address of ['p10', 'p0']) {
    cover.delete(address)
    roots.delete(address)
    tally.leave(address)
  }
  same('one address of the widest page left: its page stays')
  cover.delete('p11')
  roots.delete('p11')
  tally.leave('p11')
  same('the widest page left: the next widest bounds the grains')
  tally.leave('nowhere')
  same('an address none holds leaves nothing')
})
