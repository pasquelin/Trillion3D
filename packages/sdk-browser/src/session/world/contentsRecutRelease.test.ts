// A chunk cut again many times — the editor's static chunk under a long stroke — holds one
// resource: once a hand-over moved it to the new row and parked the old one, the old batch leaves
// the table and the session (`PlacementGrowth.releasePlacements`), and its resource, which no
// session reads any more, is let go as a mesh leaving it lets it go (`cuts.ts`, `release`): its
// pages' bytes and its triangles. Where it kept every cut until the session opened again, which
// content never asks: the bytes held grew by a cut's pages at each recut.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnRows, heldPages, keysOf, raise, terrain } from './contentsRecut.fixture.ts'
import type { Batch } from './batches.ts'

/** Frames until every joined row is resident and every mesh handed over, the cut's levels too. */
async function settle(world: Awaited<ReturnType<typeof terrain>>) {
  for (let frame = 0; frame < 8; frame++) {
    await world.frame()
    for (const batch of world.batches) if (batch.rows) world.resident.add(batch.rows)
    if (frame === 3) await world.contents.cuts.refined()
  }
}

test('a chunk cut again many times holds one resource: bytes and sources constant', async () => {
  const pages = heldPages()
  try {
    const world = await terrain(1)
    const [chunk] = world.chunks
    const readings: { bytes: number; sources: number }[] = []
    for (let recut = 0; recut < 6; recut++) {
      raise(chunk, 40 + recut, 0.1 * (recut + 1))
      world.contents.stale(chunk)
      await settle(world)
      const { cut } = world.contents.seats.get(chunk)!.batch
      assert.match(cut.key, /\/levels$/, `recut ${recut}: drawn from its levels' cut`)
      // The pages of the resource it is drawn from, and none other.
      assert.equal(pages.bytes(), pages.of(cut.runtime.urls), `recut ${recut}: its resource alone`)
      readings.push({ bytes: pages.bytes(), sources: world.batches.size - world.released.size })
    }
    assert.deepEqual(
      readings.map(({ sources }) => sources),
      Array(6).fill(1),
      'the session draws one source of it after each hand-over',
    )
    const [first] = readings
    for (const { bytes } of readings)
      assert.ok(bytes <= 1.25 * first.bytes, `bytes held: ${readings.map((r) => r.bytes)}`)
    world.contents.cuts.dispose()
  } finally {
    pages.stop()
  }
})

test('the old pages are let go only once the new row draws, and are drawn till then', async () => {
  const pages = heldPages()
  try {
    const seen: string[] = []
    const world = await terrain(1, (source) => {
      // When a source leaves: none of its rows drawn, the chunk drawn from resident pages.
      const drawn = drawnRows(chunk, world.batches)
      const parked = source.owners.every((owner) => owner !== chunk)
      seen.push(`${drawn.length}:${world.resident.has(drawn[0]?.rows ?? null!)}:${parked}`)
    })
    const [chunk] = world.chunks
    const held = world.contents.seats.get(chunk)!.batch
    raise(chunk, 40, 0.5)
    world.contents.stale(chunk)
    for (let frame = 0; frame < 4; frame++) {
      await world.frame()
      assert.equal(
        world.released.size,
        0,
        `frame ${frame}: nothing let go before the new row draws`,
      )
      assert.ok(pages.holds(held.cut.runtime.urls), `frame ${frame}: its old pages held`)
      const drawn = keysOf(drawnRows(chunk, world.batches))
      assert.deepEqual(drawn, [held.key], `frame ${frame}: drawn from them`)
    }
    const recut = [...world.batches].find((b: Batch) => b !== held && b.wearers.has(chunk))!
    world.resident.add(recut.rows!)
    await world.frame()
    assert.ok(world.released.has(held), 'the old source let go in the frame the new row draws')
    assert.deepEqual(
      seen,
      ['1:true:true'],
      'when it went, the chunk drawn once, from resident pages',
    )
    assert.ok(!pages.holds(held.cut.runtime.urls), 'its pages let go')
    assert.ok(pages.holds(recut.cut.runtime.urls), 'the new pages held')
    world.contents.cuts.dispose()
  } finally {
    pages.stop()
  }
})

// A recut a newer one passed is never drawn: the camera's cut walks its row no more from the frame
// it is passed (`sourceLetGo`), before its pages leave with its source, where it walked it, asking
// its released pages, for up to `ASK_IDLE_CUTS` cuts.
test('the rows of recuts a newer one passed are let go in the frame it is handed over, each before its source', async () => {
  let passed: Batch[] = []
  const toldFirst: boolean[] = []
  const world = await terrain(1, (source) => {
    if (passed.includes(source)) toldFirst.push(world.letGone.includes(source.rows!))
  })
  const [chunk] = world.chunks
  const held = world.contents.seats.get(chunk)!.batch
  for (const vertex of [40, 41]) {
    raise(chunk, vertex, 0.5)
    world.contents.stale(chunk)
    await world.frame()
  }
  const waiting = [...world.batches].filter((b) => b !== held && b.wearers.has(chunk))
  passed = waiting.slice(0, -1)
  assert.ok(passed.length > 0, `cut again twice, each waits: ${keysOf(waiting)}`)
  world.resident.add(waiting.at(-1)!.rows!)
  await world.frame()
  assert.equal(world.contents.seats.get(chunk)!.batch, waiting.at(-1), 'handed over to the newest')
  assert.deepEqual(
    passed.map((batch) => world.letGone.includes(batch.rows!)),
    passed.map(() => true),
    'each one passed let go',
  )
  assert.ok(
    toldFirst.length > 0 && toldFirst.every((first) => first),
    `before its source: ${toldFirst}`,
  )
  world.contents.cuts.dispose()
})
