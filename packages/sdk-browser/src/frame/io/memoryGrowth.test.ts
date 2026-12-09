// A geometry pool set above the ceiling it was sized for grows in place, the session going on — and
// a pool the device refuses keeps the pool and every table as they were.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setWebgpuMemoryBudgets } from './memory.ts'
import { coarseSession } from './memoryGrowth.fixture.ts'

test('a live setMemoryBudgets above the old ceiling grows the pool in place', async () => {
  const { rt, draw, drawn, dispose } = await coarseSession()
  try {
    const cache = rt.gpu.cache!
    // The root's grain alone, a slot holding one page.
    assert.equal(rt.setup.slots, 1)
    assert.deepEqual(drawn(), ['3'], 'the root alone, for want of room')
    const rootBytes = rt.setup.geometryPool.allocatedBytes
    // The ranks as they stand, read out: a growth rewrites the layout's tables in place
    // (`postPackedBases`), so their identity alone proves nothing.
    const ranks = () => {
      const { placement, selectionRoots } = rt.layout
      return { placement, baseOfRoot: [...placement.baseOfRoot], roots: [...selectionRoots] }
    }
    const held = ranks()
    const { packedCount } = held.placement
    const { pinned, uploadedBytes } = cache.stats()
    // One pin, the root page's: the count and that page name every pin.
    assert.equal(pinned, 1, 'one page pinned')
    assert.ok(cache.isPinned('3'), 'the root page the image draws is pinned')
    const report = await setWebgpuMemoryBudgets(rt, { geometryPoolBytes: 1 << 20 })
    assert.deepEqual([report.geometryPool.slots, report.geometryPool.clamp], [4, 'scene'])
    // The whole catalogue now fits: the new pool holds each page at its own size, in a buffer of
    // twice the old one at least, within the room the budget gives it (`geometryRoomBytes`).
    const grown = cache.buffer.size
    assert.ok(rt.setup.homes!.bytes < 4 * rt.setup.pageBytes)
    assert.equal(grown, Math.max(rt.setup.homes!.bytes, 2 * rootBytes))
    assert.equal(report.geometryPool.allocatedBytes, grown, 'what the pool holds: its buffer')
    assert.equal(report.transientBytes, rootBytes + grown, 'the old pool beside the new')
    // The same session: its pool resized, nothing prepared again.
    assert.equal(rt.gpu.cache, cache)
    // Every rank and every pin kept: the same rank tables and roots of the layout — the pool's own
    // placement is laid out anew —, the root page still resident and pinned — moved on the GPU,
    // never read nor uploaded again.
    const kept = ranks()
    assert.equal(kept.placement, held.placement, 'the same rank tables')
    assert.deepEqual(
      [kept.baseOfRoot, kept.placement.packedCount],
      [held.baseOfRoot, packedCount],
      'every rank where it was',
    )
    assert.equal(kept.roots.length, held.roots.length)
    kept.roots.forEach((root, rank) =>
      assert.equal(root, held.roots[rank], 'the same root, at its rank'),
    )
    assert.ok(cache.holds('3') && cache.isPinned('3'), 'the root page resident and pinned')
    const after = cache.stats()
    assert.deepEqual(
      [after.pinned, after.uploadedBytes],
      [pinned, uploadedBytes],
      'no pin lost, no page uploaded again',
    )
    await draw(4)
    assert.deepEqual(drawn().sort(), ['0', '1'], 'the finer clusters, once resident')
  } finally {
    await dispose()
  }
})

test('an allocation refusal during a grow leaves the pool and every table in place', async () => {
  const { rt, refusing, draw, drawn, dispose } = await coarseSession()
  try {
    const { vis, gpu } = rt
    const tables = () => ({
      pageTable: vis.pageTable,
      zeroRows: vis.zeroRows,
      bins: vis.gpuBins,
      pool: rt.setup.geometryPool,
      cache: gpu.cache,
      // The cache keeps its identity through a resize: its buffer is the pool itself. The device
      // refuses the probe, before any resize: neither the buffer nor a pin is touched.
      buffer: gpu.cache?.buffer,
      pinned: gpu.cache?.stats().pinned,
    })
    // What the tables hold, copied out: a refused grow that wrote into a table it kept would keep
    // its identity and lose its words.
    const bytesOf = (buffer: GPUBuffer | undefined) =>
      Array.from((buffer as unknown as { data: Uint8Array }).data)
    const contents = () => {
      const bins = vis.gpuBins!
      return {
        pageTable: bytesOf(vis.pageTable),
        zeroRows: bytesOf(vis.zeroRows),
        indirect: bytesOf(bins.indirectBuffer),
        instances: bytesOf(bins.instanceBuffer),
        slotOffsets: bytesOf(bins.slotOffsetBuffer),
        buffer: bytesOf(gpu.cache?.buffer),
        pool: structuredClone(rt.setup.geometryPool),
      }
    }
    const before = tables()
    for (const [name, held] of Object.entries(before))
      assert.ok(held !== undefined, `${name}: a table the grow leaves alone`)
    const written = contents()
    refusing.on = true
    const report = await setWebgpuMemoryBudgets(rt, { geometryPoolBytes: 1 << 20 })
    assert.equal(report.geometryPool.slots, 1, 'the pool in place is kept')
    assert.equal(report.evictedPages, 0)
    for (const [name, held] of Object.entries(tables()))
      assert.equal(held, before[name as keyof typeof before], `${name}: the same, not a copy`)
    const after = contents()
    for (const name of Object.keys(written) as (keyof typeof written)[])
      assert.deepEqual(after[name], written[name], `${name}: every word as it was`)
    // The session draws on, from what it holds.
    await draw()
    assert.deepEqual(drawn(), ['3'])
  } finally {
    await dispose()
  }
})

test('a setting on a lost device is kept for the rebuild, and asks nothing of the device', async () => {
  const { rt, dispose } = await coarseSession()
  try {
    const { vis } = rt,
      held = { table: vis.pageTable, bins: vis.gpuBins }
    rt.run.lost = true
    const report = await setWebgpuMemoryBudgets(rt, { geometryPoolBytes: 1 << 20 })
    assert.equal(report.geometryPool.slots, 4, 'the host budget holds')
    // Nothing is asked of the lost device: its tables are the rebuild's to make.
    assert.deepEqual({ table: vis.pageTable, bins: vis.gpuBins }, held)
  } finally {
    await dispose()
  }
})
