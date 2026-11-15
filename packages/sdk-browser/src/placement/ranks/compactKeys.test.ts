// A page that adds and removes meshes of geometries of their own for a long time — a game's shots,
// an editor's adds and deletes —: at the compaction their roots let go ask (`compactSession.ts`),
// the residency gives back the keys of the addresses no record names any more, the numbers of the
// streaming pages none of whose keys stays and the ranks of the requests no record names
// (`compactKeys.ts`), where each address joined kept its entries for the session's life — the
// catalogue's, the streaming pages' with a record shell each, the request ranks', the cover's. The
// next source takes the numbers given back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { primitive, session } from '../append/appendSession.fixture.ts'
import { releaseWebgpuPlacements } from '../append/webgpuRelease.ts'
import { startGrownCut } from '../growth/grownCutStart.ts'
import { adoptGrownCut } from '../webgpuGrownCut.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** The sources let go before a cut beside is asked (`compactionDue`). */
const LET_GO = 64

/** What the residency numbers of the catalogue: its keys and addresses, its streaming pages, the
 *  cover's table, the request ranks. */
const tablesOf = ({ setup }: WebgpuPagesRuntime) => ({
  keys: setup.tracking.pageCatalog.length,
  addresses: setup.tracking.pageCatalogIds.size,
  units: setup.tracking.units.count,
  cover: setup.bootstrapKey.holders.length,
  ranks: setup.requestUrls.length,
  requests: setup.requests.size,
})

/** The records the streaming pages hold. */
const unitRecords = ({ setup }: WebgpuPagesRuntime) => {
  const { units } = setup.tracking
  return Array.from({ length: units.count }, (_, unit) => units.records(unit)).flat()
}

/** One source of a primitive and a geometry of its own, `fresh-k`, joined: the numbers its page
 *  took — its key, its streaming page, its rank — and the source. */
async function joined(world: Awaited<ReturnType<typeof session>>, k: number) {
  const { rt } = world
  assert.equal((await world.join(1, primitive(100 + k, `fresh-${k}`), true)).refused, undefined)
  const [page] = rt.layout.selectionRoots.at(-1)!.pages
  const key = rt.setup.tracking.keyOf(page)
  return {
    numbers: [key, rt.setup.tracking.units.of(key), page.requestIndex],
    source: page.drawSource!,
  }
}

/** The pin step read what the sources let go left of the cover, then the cut beside their roots
 *  ask made and adopted: the compaction. */
async function compacted(rt: WebgpuPagesRuntime) {
  rt.services.residency.queueCuts({ cuts: [], first: null })
  assert.equal(startGrownCut(rt), false)
  assert.ok(rt.growth?.making, 'a cut asked beside the running one')
  await rt.growth.making
  assert.ok(adoptGrownCut(rt), 'adopted')
  assert.equal(rt.layout.rootsLeft, 0, 'compacted')
}

test('sources of their own joined and let go past a compaction leave the residency’s numbers as they were before them', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    rt.context.readPage = async () => new Uint32Array([0, 1, 2])
    const before = tablesOf(rt)
    for (let k = 0; k < LET_GO; k++) releaseWebgpuPlacements(rt, (await joined(world, k)).source)
    assert.ok(tablesOf(rt).keys > before.keys, 'each kept its numbers until the compaction')
    await compacted(rt)
    assert.deepEqual(tablesOf(rt), before, 'every table as it held before them')
    assert.ok(!unitRecords(rt).some((rec) => rec.left), 'no record let go held by a streaming page')
  } finally {
    world.dispose()
  }
})

test('the numbers sources let go gave back before one that stays are the next source’s', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    rt.context.readPage = async () => new Uint32Array([0, 1, 2])
    const before = tablesOf(rt)
    const gone: Awaited<ReturnType<typeof joined>>[] = []
    for (let k = 0; k < LET_GO; k++) gone.push(await joined(world, k))
    // One that stays, numbered after them.
    await joined(world, LET_GO)
    for (const { source } of gone) releaseWebgpuPlacements(rt, source)
    await compacted(rt)
    const held = tablesOf(rt)
    assert.deepEqual(
      [held.addresses, held.requests],
      [before.addresses + 1, before.requests + 1],
      'the source that stays alone named',
    )
    assert.equal(held.keys, before.keys + LET_GO + 1, 'its key last: those before it given back')
    const next = await joined(world, LET_GO + 1)
    assert.deepEqual(next.numbers, gone[0]!.numbers, 'the next takes the lowest of each')
    assert.equal(tablesOf(rt).keys, held.keys, 'no key added')
  } finally {
    world.dispose()
  }
})
