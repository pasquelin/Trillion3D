import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../selection/types.ts'
import type { GpuCut } from '../../gpu/core/selection.ts'
import { createWebgpuPageTracking } from '../rows/page/pageTracking.ts'
import { createPageRequests } from './pageRequests.ts'
import { referenceRequests, requestFrames, requestWorld } from './pageRequests.fixture.ts'

/** Each streaming page's priority in `table`, the catalogue's every one. */
const priorities = (table: { priorityOf(unit: number): number }, units: number) =>
  Array.from({ length: units }, (_, unit) => table.priorityOf(unit))

test('the generated world holds what the tables must meet: a loop of streaming pages, a cover, a page without bytes', () => {
  const world = requestWorld()
  const { parents } = world.options(),
    { units } = world.tracking
  const looped = (unit: number, path = new Set<number>()): boolean =>
    path.has(unit) || parents(unit).some((parent) => looped(parent, new Set([...path, unit])))
  assert.ok(
    Array.from({ length: units.count }, (_, unit) => unit).some((unit) => looped(unit)),
    'a lift meets a streaming page it is in',
  )
  assert.ok(world.covered.size > 0, 'a cover')
  assert.ok(
    world.packed.some((rec) => rec.url === ''),
    'a record with no page',
  )
})

test('the dense table names the requests the hashed one does, frame by frame: its keys, records, priorities and count', () => {
  const world = requestWorld(),
    units = world.tracking.units.count
  const dense = createPageRequests(world.options()),
    reference = referenceRequests(world.options())
  let bounded = 0
  for (const [f, { cuts, prefetch }] of requestFrames(world, 300).entries()) {
    if (prefetch) {
      dense.prefetch(prefetch.pages, prefetch.updates, prefetch.priority)
      reference.prefetch(prefetch)
    }
    dense.take(cuts)
    reference.take(cuts)
    assert.equal(dense.count, reference.count, `frame ${f}: count`)
    assert.deepEqual([...dense.keys.subarray(0, dense.count)], reference.keys, `frame ${f}: keys`)
    for (let at = 0; at < dense.count; at++)
      assert.equal(dense.recordAt(at), reference.recordAt(at), `frame ${f}: record ${at}`)
    const held = priorities(dense, units)
    assert.deepEqual(held, priorities(reference, units), `frame ${f}: priorities`)
    for (let unit = 0; unit < units; unit++)
      assert.equal(dense.requested(unit), held[unit] > 0, `frame ${f}: unit ${unit} requested`)
    if (held.includes(0xffffffff)) bounded++
  }
  assert.ok(bounded > 0, 'a request at the largest word: no lift past it')
})

test('a streaming page a source numbers after the table holds its arrays is requested as the first ones are', () => {
  const rec = (url: string) => ({ url, level: 0 }) as unknown as PageRec
  const first = [rec('a'), rec('b')],
    later = [rec('c'), rec('d')],
    packed = [...first, ...later]
  const tracking = createWebgpuPageTracking(first)
  const requests = createPageRequests({
    ...{ packedPages: packed, keyOf: tracking.keyOf, units: tracking.units },
    ...{ parents: () => [], covers: () => false, closure: { closeOver() {} } },
  })
  const cut = (pages: number[]) =>
    ({
      result: {
        requests: { pages, counts: pages.map(() => 1), priorities: pages.map((p) => 10 + p) },
      },
    }) as unknown as GpuCut
  requests.take([cut([0, 1])])
  tracking.append(later)
  requests.take([cut([1, 3])])
  const unit = (page: PageRec) => tracking.units.of(tracking.keyOf(page))
  assert.deepEqual(
    packed.map((page) => requests.priorityOf(unit(page))),
    [0, 11, 0, 13],
    'the later one at its priority, the one left out of the update at none',
  )
  assert.equal(requests.count, 2)
})
