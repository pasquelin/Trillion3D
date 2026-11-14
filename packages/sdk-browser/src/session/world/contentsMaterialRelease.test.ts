// A mesh given another material is drawn from a batch of the same resource in that material; once
// handed over, its old batch leaves the table and the session (`PlacementGrowth.releasePlacements`),
// though the resource stays, worn by the new one (`contents.ts`, `letGoEmptied`): the session lets
// its records and the classes they wore go, and leaves the pages to the source that shares them.
// The entry no batch wears any more goes with it (`keepWornEntries`). Where only the last batch of a
// resource left: every edit of a material kept the old batch's source in the session, its records
// counted, its graph's classes and their pipelines never let go, and the world kept its entry till
// the next opening.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { heldPages, terrain } from './contentsRecut.fixture.ts'

test('a mesh given another material lets its old batch of the same resource go, the resource held', async () => {
  const pages = heldPages()
  try {
    const world = await terrain(1)
    const [chunk] = world.chunks
    // Settled first: every row resident, the resource refined into its levels.
    for (let frame = 0; frame < 8; frame++) {
      await world.frame()
      for (const batch of world.batches) if (batch.rows) world.resident.add(batch.rows)
      if (frame === 3) await world.contents.cuts.refined()
    }
    const old = world.contents.seats.get(chunk)!.batch
    const released = world.released.size
    chunk.material = material.meshStandard({ color: '#ff0000' })
    world.contents.stale(chunk)
    for (let frame = 0; frame < 4; frame++) await world.frame()
    const worn = [...world.batches].find((batch) => batch !== old && batch.wearers.has(chunk))
    assert.ok(worn?.rows, 'a batch of the new material joined')
    assert.equal(worn.cut, old.cut, 'of the same resource')
    assert.equal(world.released.size, released, 'nothing let go before the new row draws')
    world.resident.add(worn.rows!)
    await world.frame()
    assert.equal(world.contents.seats.get(chunk)!.batch, worn, 'handed over')
    assert.ok(world.released.has(old), 'its old batch left the session')
    assert.ok(!world.released.has(worn), 'the new one draws on')
    assert.ok(pages.holds(old.cut.runtime.urls), 'the resource they share held')
    assert.notEqual(worn.entry, old.entry)
    assert.equal(
      old.entry.surfaces.length,
      0,
      'the entry no batch wears let go, its surfaces with it',
    )
    assert.ok(worn.entry.surfaces.length > 0, 'the one worn kept')
    world.contents.cuts.dispose()
  } finally {
    pages.stop()
  }
})
