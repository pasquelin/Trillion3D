// A static mesh whose vertices are written is cut again: new pages, a new resource, a new batch.
// The editor's terrain chunk under a stroke, or forty-three of them at once under its Mirror tool,
// keeps its old pages on screen until the session draws the new ones with every page resident —
// then the coarser levels its cut is refined into, the same way — and is drawn once in every
// frame, never nowhere (`seats.ts`, `handOver`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnRows, keysOf, raise, terrain } from './contentsRecut.fixture.ts'

test('a chunk cut again is drawn from its old pages until its new ones are resident', async () => {
  const world = await terrain(1)
  const [chunk] = world.chunks
  const held = world.contents.seats.get(chunk)!
  raise(chunk, 40, 0.5)
  world.contents.stale(chunk)
  for (let frame = 0; frame < 4; frame++) {
    await world.frame()
    assert.ok(world.contents.seats.get(chunk) === held, `frame ${frame}: its old row`)
    const drawn = keysOf(drawnRows(chunk, world.batches))
    assert.deepEqual(drawn, [held.batch.key], `frame ${frame}: once`)
  }
  const recut = [...world.batches].find((batch) => batch !== held.batch && batch.wearers.has(chunk))
  assert.ok(recut, 'its new resource joined the session')
  assert.ok(recut.cut !== held.batch.cut, 'cut again')
  world.resident.add(recut.rows!)
  await world.frame()
  const drawn = keysOf(drawnRows(chunk, world.batches))
  assert.deepEqual(drawn, [recut.key], 'its new row, the old parked with it')
  world.contents.cuts.dispose()
})

test("forty-three chunks cut again at once each draw in every frame, until their levels' cut", async () => {
  const world = await terrain(43)
  world.chunks.forEach((chunk, k) => (raise(chunk, k + 10, 0.5), world.contents.stale(chunk)))
  for (let frame = 0; frame < 30; frame++) {
    await world.frame()
    for (const chunk of world.chunks) {
      const drawn = drawnRows(chunk, world.batches)
      assert.equal(drawn.length, 1, `frame ${frame}: drawn once`)
      assert.ok(world.resident.has(drawn[0].rows!), `frame ${frame}: from resident pages`)
    }
    // The session makes the pages it joined resident a few chunks a frame, out of order, and all
    // of them from frame 20 on.
    const waiting = [...world.batches].filter((b) => b.rows && !world.resident.has(b.rows))
    for (const batch of waiting.filter((_, k) => frame >= 20 || (k * 7 + frame) % 5 === 0))
      world.resident.add(batch.rows!)
    // Once the first cuts drew, each is refined into its levels: read again and moved once more.
    if (frame === 10) await world.contents.cuts.refined()
  }
  const cuts = new Set(world.chunks.map((chunk) => world.contents.seats.get(chunk)!.batch.cut))
  assert.equal(cuts.size, 43, 'each drawn from its own new resource')
  for (const cut of cuts) assert.match(cut.key, /\/levels$/, 'refined into its levels')
  world.contents.cuts.dispose()
})
