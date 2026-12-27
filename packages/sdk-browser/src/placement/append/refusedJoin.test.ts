// A join refused once the catalogue took its records — the pool refused, or the host gave no bytes
// for its cover (`joinCatalogued`) — lets them go for good (`leaveCatalogue`): the census, which
// counted them in as the catalogue took them, counts them out, so that the classes they drew under
// can be let go. Where they stayed counted, every refused join held its classes for the session's
// life. The primitive a refused join brought leaves the manifest (`leavePrimitive`): asked again,
// the join brings it anew. A join whose primitive's drawing source left meanwhile, refused at
// whatever stage or thrown, lets go of the pages that source handed it (`joinEnded`); landed, it
// draws them.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { rowSource } from './classMove.fixture.ts'
import { addWebgpuPlacements } from './webgpuAppend.ts'
import { releaseWebgpuPlacements } from './webgpuRelease.ts'
import { primitive, session } from './appendSession.fixture.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import { pageAddress, pageUnit } from '../../geometry/rows/page/pageSlots.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { VIS_MAX_PAGE_TRIANGLES } from '../../visibility/visWords.ts'

/** A source of one row of mesh 8 worn with `surface` (`rowSource`). */
const sourceOf = (surface: ReturnType<typeof G.basicSurface>) => rowSource(surface, 1, 8)

/** A source of one row worn with `surface`, bringing the primitive `fresh`, joins `rt` and is
 *  refused: the host gives no bytes for its cover. */
async function refusedJoin(rt: WebgpuPagesRuntime, surface: ReturnType<typeof G.basicSurface>) {
  const refused = await addWebgpuPlacements(rt, sourceOf(surface), primitive(8, 'fresh'))
  assert.equal(refused, 'the host gave no bytes for the pages of its cover')
}

test('a join refused once the catalogue took its records lets them go, their surface out of the census', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    // The host has no bytes for any page: the cover of the primitive it brings is never read.
    rt.services.hasBytes = () => false
    const surface = G.basicSurface({ color: 0x0000ff, side: G.DOUBLE_SIDE })
    await refusedJoin(rt, surface)
    const records = rt.setup.allPages.filter((rec) => rec.url.includes('fresh'))
    assert.ok(records.length > 0, 'taken by the catalogue')
    assert.ok(
      records.every((rec) => rec.left),
      'let go for good',
    )
    assert.ok(
      ![...rt.vis.shadeCensus!.surfaces].includes(surface),
      'their surface out of the census',
    )
    assert.ok(
      records.every((rec) => rec.material === surfaceOf([]) && rec.drawSource === undefined),
      'each wears no material and names no source, both let go',
    )
  } finally {
    world.dispose()
  }
})

test('a join whose pool throws lets its records go, and asked again it is given room for them', async () => {
  const world = await session(1)
  try {
    const { rt } = world,
      { setup } = rt,
      cache = rt.gpu.cache!,
      { resizedBytes } = cache,
      surface = G.basicSurface({ color: 0x0000ff, side: G.DOUBLE_SIDE }),
      asked = (name: string) => addWebgpuPlacements(rt, sourceOf(surface), primitive(8, name)),
      brought = (name: string) => setup.allPages.filter((rec) => rec.url.includes(name))
    cache.resizedBytes = () => {
      cache.resizedBytes = resizedBytes
      throw new Error('no memory')
    }
    await assert.rejects(asked('fresh'), /no memory/)
    const records = brought('fresh')
    assert.ok(records.length > 0, 'taken by the catalogue')
    assert.ok(
      records.every((rec) => rec.left),
      'let go for good',
    )
    assert.ok(![...rt.vis.shadeCensus!.surfaces].includes(surface), 'out of the census')
    // The next join asks room for the pages the census holds no width of (`growCatalogue`).
    const { unitWidths } = setup.census
    assert.ok(!records.some((rec) => unitWidths.has(pageUnit(rec).unit)), 'nor counted as housed')
    rt.context.readPage = async () => new Uint32Array([0, 1, 2])
    assert.equal(await asked('again'), undefined, 'asked again, it joins')
    const joined = brought('again')
    assert.ok(joined.length > 0)
    assert.ok(
      joined.every((rec) => cache.get(pageAddress(rec))),
      'its cover is in the pool',
    )
  } finally {
    world.dispose()
  }
})

// The pages the refused join brought leave the cover, its list, the pool and the streamer's
// catalogue as a released source's do (`letRefusedPagesGo`): the cover it grew took no holder, and
// what the session opened with stays as it was.
test('a join refused once the catalogue took its records lets the pages it brought go', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    const { setup } = rt
    rt.services.hasBytes = () => false
    const forgotten: string[] = []
    rt.context.forgetPages = (urls) => void appendAll(forgotten, urls)
    const [opened] = rt.layout.selectionRoots[0].pages
    const holders = (rec: typeof opened) => setup.bootstrapKey.holders[setup.tracking.keyOf(rec)]
    await refusedJoin(rt, G.basicSurface({ color: 0x00ffff, side: G.DOUBLE_SIDE }))
    const [page] = setup.allPages.filter((rec) => rec.url === 'fresh')
    assert.ok(!setup.coverUrls.has('fresh') && !setup.rootUrls.has('fresh'), 'out of the cover')
    assert.ok(
      !setup.bootstrap.some((rec) => rec.url === 'fresh'),
      "out of the cover's list, which the host retains",
    )
    assert.equal(holders(page), 0, 'no holder taken where none was given')
    assert.deepEqual(forgotten, ['fresh'], "out of the streamer's catalogue")
    assert.ok(!setup.sourceBytes.has('fresh') && !page.array, 'no byte of it held')
    // What the session opened with draws as before.
    assert.ok(setup.coverUrls.has(opened.url) && holders(opened) === 1)
    assert.ok(setup.bootstrap.includes(opened))
  } finally {
    world.dispose()
  }
})

test('a join refused lets the primitive it brought leave the manifest: asked again, it joins', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    const opened = [...rt.context.metadata.primitives]
    const hasBytes = rt.services.hasBytes
    rt.services.hasBytes = () => false
    await refusedJoin(rt, G.basicSurface({ color: 0xff00ff, side: G.DOUBLE_SIDE }))
    assert.deepEqual(rt.context.metadata.primitives, opened, 'out of the manifest')
    assert.equal(rt.setup.collector.primitiveOf({ meshes: 8 }), undefined, 'found no more')
    // The host has the bytes now: the same ranks join, from pages of their own.
    rt.services.hasBytes = hasBytes
    rt.context.readPage = async () => new Uint32Array([0, 1, 2])
    assert.equal((await world.join(1, primitive(8, 'again'))).refused, undefined, 'it joins')
  } finally {
    world.dispose()
  }
})

/** How the join of the race is refused: what `refuse` sets on `rt` for the primitive `fresh` the
 *  join brings, undone once it answered, and the refusal it answers (`said`), or the error it
 *  rejects with, unchanged. */
type Refusal = {
  when: string
  refuse(rt: WebgpuPagesRuntime, fresh: ReturnType<typeof primitive>): () => void
  said: RegExp | Error
}

/** The pool refuses its size: once the catalogue took the join's records (`joinCatalogued`). */
const POOL: Refusal = {
  when: 'once the catalogue took its records',
  refuse({ setup }) {
    const poolFor = setup.geometryPoolFor
    setup.geometryPoolFor = () => undefined as never
    return () => void (setup.geometryPoolFor = poolFor)
  },
  said: /^the device refused the size of the page pool$/,
}

/** Its page wider than a visibility identifier addresses as the join collects its records: before
 *  the catalogue took them (`catalogueRefusal`). */
const WIDE: Refusal = {
  when: 'before the catalogue took its records',
  refuse(_, fresh) {
    const [page] = fresh.pages as { count: number }[]
    const { count } = page
    page.count = 3 * (VIS_MAX_PAGE_TRIANGLES + 1)
    return () => void (page.count = count)
  },
  said: /^a page wider than a visibility identifier addresses \(fresh: /,
}

/** What the collection of the join throws, once: a primitive it finds no more. */
const MISSING = new Error('Missing primitive association: 8/0')

/** The collection of its records throws (`createCollector`, `add`): the join rejects, where it
 *  answered no refusal and ended as none. */
const THROWN: Refusal = {
  when: 'by a throw as it collects its records',
  refuse({ setup }) {
    const { collector } = setup,
      add = collector.add
    collector.add = () => {
      collector.add = add
      throw MISSING
    }
    return () => void (collector.add = add)
  },
  said: MISSING,
}

/** The race of two sources of one primitive in `world`: `fresh` joined and drawn, its covered page
 *  given a holder by its join and pinned in the pool; then another source of it joins while the
 *  drawing one leaves, handing the pages to that join (`releaseWebgpuPlacements`, `handToJoins`),
 *  and the join is refused as `refusal` says. */
async function raceRefused(world: Awaited<ReturnType<typeof session>>, refusal: Refusal) {
  const { rt } = world
  const { setup } = rt
  const fresh = primitive(8, 'fresh')
  rt.context.readPage = async () => new Uint32Array([0, 1, 2])
  assert.equal((await world.join(1, fresh)).refused, undefined)
  const [page] = rt.layout.selectionRoots.at(-1)!.pages
  const holders = () => setup.bootstrapKey.holders[setup.tracking.keyOf(page)]
  assert.equal(holders(), 1, 'covered by its join')
  assert.ok(rt.gpu.cache!.isPinned('fresh'), 'pinned in the pool by its join')
  const opened = rt.context.metadata.primitives.filter((held) => held !== fresh)
  const undo = refusal.refuse(rt, fresh)
  const joining = addWebgpuPlacements(
    rt,
    sourceOf(G.basicSurface({ color: 0xffff00, side: G.DOUBLE_SIDE })),
    fresh,
  )
  releaseWebgpuPlacements(rt, page.drawSource!)
  const answer = await joining.catch((error: unknown) => error)
  undo()
  if (refusal.said instanceof Error) assert.equal(answer, refusal.said, 'its error, unchanged')
  else assert.match(String(answer), refusal.said)
  return { fresh, opened, holders }
}

for (const refusal of [POOL, WIDE, THROWN]) {
  // The join, refused, lets the pages go, nothing drawing the primitive any more — and the
  // primitive leaves the manifest with them, which the join found held at its start: kept, the next
  // source of it found it held, joined the manifest nor admitted its pages, and never streamed.
  // Mutant: the primitive left only by a join that found none held, red.
  test(`a join refused ${refusal.when}, the source drawing its primitive gone meanwhile, takes the primitive out of the manifest`, async () => {
    const world = await session(1)
    try {
      const { rt } = world
      const { fresh, opened } = await raceRefused(world, refusal)
      assert.deepEqual(rt.context.metadata.primitives, opened, 'out of the manifest')
      assert.equal(rt.setup.collector.primitiveOf({ meshes: 8 }), undefined, 'found no more')
      // The next source of it brings it anew, its pages admitted again.
      const admitted: string[] = []
      rt.context.admitPages = (pages) => {
        for (const { url } of pages) admitted.push(url)
      }
      assert.equal((await world.join(1, fresh)).refused, undefined, 'it joins')
      assert.ok(admitted.includes('fresh'), 'its pages admitted again')
    } finally {
      world.dispose()
    }
  })

  // The pages the drawing source handed the join as it left, with the holder its own join gave
  // their cover, go as that source's leave would have let them go — out of the cover, the host's
  // bytes and the pool —, where they stayed covered, pinned in the pool and their key never given
  // back, for the session. Mutants: no record of the roots handed to a join, red; refused before
  // the catalogue, nothing handed let go, red (`WIDE`); refused once the catalogue took its
  // records, its own let go before the handed ones, the holder kept, red (`POOL`); a join that
  // throws not ended as a refused one, red (`THROWN`).
  test(`a join refused ${refusal.when}, the source drawing its primitive gone meanwhile, lets go of the pages that source handed it`, async () => {
    const world = await session(1)
    try {
      const { setup, gpu } = world.rt
      const { holders } = await raceRefused(world, refusal)
      assert.equal(holders(), 0, 'no holder left')
      assert.ok(!setup.coverUrls.has('fresh') && !setup.rootUrls.has('fresh'), 'out of the cover')
      assert.ok(!setup.sourceBytes.has('fresh'), 'no byte of it held')
      assert.ok(!gpu.cache!.isPinned('fresh') && !gpu.cache!.holds('fresh'), 'out of the pool')
    } finally {
      world.dispose()
    }
  })
}

// The join that lands, the source drawing its primitive gone meanwhile, draws the pages that source
// handed it, covered still by the holder that source's join gave them, and lets them go as it
// leaves, that holder with them (`uncover`): its own cover took none, the pages covered already.
// Mutant: a join that lands lets the pages handed to it go, red.
test('a join that lands, the source drawing its primitive gone meanwhile, holds the pages handed to it until it leaves', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    const { setup } = rt
    rt.context.readPage = async () => new Uint32Array([0, 1, 2])
    const fresh = primitive(8, 'fresh')
    assert.equal((await world.join(1, fresh)).refused, undefined)
    const [page] = rt.layout.selectionRoots.at(-1)!.pages
    const holders = () => setup.bootstrapKey.holders[setup.tracking.keyOf(page)]
    const joining = world.join(1, fresh)
    releaseWebgpuPlacements(rt, page.drawSource!)
    assert.equal((await joining).refused, undefined, 'it joins')
    assert.ok(setup.coverUrls.has('fresh') && holders() === 1, 'covered still')
    assert.ok(rt.gpu.cache!.isPinned('fresh'), 'pinned in the pool still')
    const [joined] = rt.layout.selectionRoots.at(-1)!.pages
    releaseWebgpuPlacements(rt, joined.drawSource!)
    assert.equal(holders(), 0, 'its holder let go as it leaves')
    assert.ok(!setup.coverUrls.has('fresh'), 'out of the cover')
  } finally {
    world.dispose()
  }
})
