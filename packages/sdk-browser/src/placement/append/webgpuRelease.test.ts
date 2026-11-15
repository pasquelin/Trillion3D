// The last source of a primitive leaves a running session (`webgpuRelease.ts`): the pages its
// roots read leave the root cover — their holder gone, unpinned and out of the pool at the next
// pin step —, the streamer's catalogue with their cached bytes, the bundles that carry them with
// their primitive, and the host's tables with their index bytes; what the session opened with
// stays as it was; its records, listed till the next compaction and by the residency for the
// session, read none of its vertices; its primitive leaves the manifest, its finder and the
// collector's templates. One whose primitive another source draws leaves the pages to it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { primitive, session, streamed } from './appendSession.fixture.ts'
import { releaseWebgpuPlacements } from './webgpuRelease.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { sourcePrimitive } from './classMoves.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import type { Primitive } from '../../../../sdk-core/src/contracts/geometry.ts'

test("a source let go takes its pages out of the cover, the catalogue and the host's bytes", async () => {
  const world = await session(1)
  try {
    const { rt } = world
    const { setup } = rt
    const forgotten: string[] = []
    rt.context.readPage = async () => new Uint32Array([0, 1, 2])
    rt.context.forgetPages = (urls) => void appendAll(forgotten, urls)
    assert.equal((await world.join(1, primitive(8, 'fresh'))).refused, undefined)
    const joined = rt.layout.selectionRoots.at(-1)!,
      [opened] = rt.layout.selectionRoots
    const [page] = joined.pages,
      [kept] = opened.pages
    const holders = (rec: typeof page) => setup.bootstrapKey[setup.tracking.keyOf(rec)]
    assert.equal(page.url, 'fresh')
    assert.ok(setup.coverUrls.has('fresh') && holders(page) === 1, 'covered by its join')
    assert.ok(setup.sourceBytes.has('fresh') && page.array, 'its bytes at hand')
    const source = page.drawSource!
    releaseWebgpuPlacements(rt, source)
    assert.ok(!setup.coverUrls.has('fresh') && !setup.rootUrls.has('fresh'), 'out of the cover')
    assert.ok(
      !setup.bootstrap.some((rec) => rec.url === 'fresh'),
      "out of the cover's list, which the host retains",
    )
    assert.equal(holders(page), 0, 'its holder gone')
    assert.deepEqual(forgotten, ['fresh'], 'out of the catalogue')
    assert.ok(!setup.sourceBytes.has('fresh') && !page.array, 'its bytes let go')
    // The source the session opened with draws as before.
    assert.ok(setup.coverUrls.has(kept.url) && holders(kept) === 1)
    assert.ok(setup.bootstrap.includes(kept), "still in the cover's list")
    assert.ok(setup.sourceBytes.has(kept.url) && kept.array)
    // Let go again, nothing moves: no holder taken twice.
    releaseWebgpuPlacements(rt, source)
    assert.equal(holders(page), 0)
    assert.equal(holders(kept), 1)
  } finally {
    world.dispose()
  }
})

/** `world` joined by a source of `brought`, its pages read by the host, then let go: what its
 *  streamer was told to forget meanwhile. */
async function joinedAndLetGo(world: Awaited<ReturnType<typeof session>>, brought: Primitive) {
  const { rt } = world
  const forgotten: string[] = []
  rt.context.readPage = async () => new Uint32Array([0, 1, 2])
  rt.context.forgetPages = (urls) => void appendAll(forgotten, urls)
  assert.equal((await world.join(1, brought)).refused, undefined)
  const [page] = rt.layout.selectionRoots.at(-1)!.pages
  assert.equal(page.streamUrl, brought.streams!.pages[0].url, 'its record asks for its bundle')
  releaseWebgpuPlacements(rt, page.drawSource!)
  return forgotten
}

// A cooked mesh's primitive is read through the bundles that carry its pages, admitted with it as
// it joined the manifest (`primitivePages`): let go with its last source, they leave the streamer's
// catalogue with it (`forgetPrimitivePages`), where its records' pages alone left it and each bundle
// stayed catalogued, its table bytes held, for the session. Mutants: the primitive leaving the
// manifest forgets none of its pages, red; a bundle a record let go asks for read still, red.
test("a source let go takes the bundles its primitive is read through out of the streamer's catalogue", async () => {
  const world = await session(1)
  try {
    const forgotten = await joinedAndLetGo(world, streamed(8, 'fresh', 'fresh-bundle'))
    assert.deepEqual(forgotten, ['fresh', 'fresh-bundle'], 'its page and its bundle, once each')
  } finally {
    world.dispose()
  }
})

// The primitives of one container share the bundles that carry their pages: one let go keeps those
// another primitive of the manifest is read through — forgotten, a join of it would read them
// through a catalogue that names them no more. Mutant: the manifest not walked for the bundles its
// other primitives are read through, red.
test('a source let go keeps the bundles another primitive of the manifest is read through', async () => {
  const world = await session(1)
  try {
    world.rt.context.metadata.primitives.push(streamed(9, 'other', 'shared-bundle'))
    const forgotten = await joinedAndLetGo(world, streamed(8, 'fresh', 'shared-bundle'))
    assert.deepEqual(forgotten, ['fresh'], 'its page alone, the bundle kept')
  } finally {
    world.dispose()
  }
})

// A primitive's leave learns which of its pages another primitive of the manifest is read through
// from a count of the primitives naming each (`manifestUrlCount`), which follows the manifest's
// joins and leaves: it reads its own pages alone, where it walked every other primitive's bundles,
// or all their pages — a cell merged again at each switch of a city's lamps walking every page of
// the city. A primitive counted (at the leave before its own) is counted out as it leaves. Mutants:
// the manifest walked at each leave, red; a primitive that leaves not counted out, red.
test("a source let go reads none of the manifest's other primitives, and its primitive is counted out", async () => {
  const world = await session(1)
  try {
    const { rt } = world
    let reads = 0
    const counted = (made: Primitive) => {
      const { pages, streams } = made
      return Object.defineProperties(made, {
        pages: {
          get() {
            reads++
            return pages
          },
        },
        streams: {
          get() {
            reads++
            return streams
          },
        },
      })
    }
    for (let k = 0; k < 4; k++)
      rt.context.metadata.primitives.push(counted(streamed(20 + k, `other-${k}`, 'shared-bundle')))
    // The first leave of the session counts the manifest's urls, once.
    await joinedAndLetGo(world, streamed(8, 'fresh', 'fresh-bundle'))
    const joined = async (made: Primitive) => {
      assert.equal((await world.join(1, made)).refused, undefined)
      return rt.layout.selectionRoots.at(-1)!.pages[0].drawSource!
    }
    const again = await joined(streamed(9, 'again', 'shared-bundle')),
      last = await joined(streamed(10, 'last', 'last-bundle'))
    const forgotten: string[] = []
    rt.context.forgetPages = (urls) => void appendAll(forgotten, urls)
    reads = 0
    releaseWebgpuPlacements(rt, again)
    assert.deepEqual(forgotten.splice(0), ['again'], 'its page alone, the others share its bundle')
    releaseWebgpuPlacements(rt, last)
    assert.deepEqual(forgotten, ['last', 'last-bundle'], 'counted by the leave before, counted out')
    assert.equal(reads, 0, 'no other primitive of the manifest read')
  } finally {
    world.dispose()
  }
})

test('a record drawn from a geometry page lets its index bytes go, which no eviction drops', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    rt.context.readPage = async () => new Uint32Array([0, 1, 2])
    assert.equal((await world.join(1, primitive(8, 'fresh'))).refused, undefined)
    const [page] = rt.layout.selectionRoots.at(-1)!.pages
    // As a static cut's record: drawn from its geometry page, its index bytes by that address,
    // views on the one buffer its cut was transferred in (`dropPage` leaves such a request).
    page.geometryPage = { url: 'fresh-geometry' } as typeof page.geometryPage
    rt.setup.sourceBytes.set('fresh-geometry', new Uint8Array(page.array!.buffer))
    releaseWebgpuPlacements(rt, page.drawSource!)
    assert.ok(!page.array, 'its index bytes let go')
    assert.ok(!rt.setup.sourceBytes.has('fresh-geometry'), 'and the host table of them')
  } finally {
    world.dispose()
  }
})

test('a source let go leaves its records reading none of its vertices: its geometry goes with it', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    rt.context.readPage = async () => new Uint32Array([0, 1, 2])
    assert.equal((await world.join(1, primitive(8, 'fresh'), true)).refused, undefined)
    const [page] = rt.layout.selectionRoots.at(-1)!.pages
    const source = page.drawSource!,
      { attributes } = source
    assert.equal(page.attributes, attributes, "its record reads its geometry's vertices")
    releaseWebgpuPlacements(rt, source)
    // Every list of the session that names a record: the catalogue's, its requests', the roots'
    // and the residency's streaming pages'.
    const { units } = rt.setup.tracking
    const named = [
      ...rt.setup.allPages,
      ...[...rt.setup.byUrl.values()].flat(),
      ...rt.layout.selectionRoots.flatMap((root) => root.pages),
      ...Array.from({ length: units.count }, (_, unit) => units.records(unit)).flat(),
    ]
    assert.ok(named.includes(page) && page.left, 'its record, let go for good, still listed')
    assert.ok(!named.some((rec) => rec.attributes === attributes), 'none reads its vertices')
    assert.deepEqual(Object.keys(page.attributes), [], 'it reads none')
  } finally {
    world.dispose()
  }
})

// A page that adds and removes meshes of geometries of their own — a game's shots, an editor's adds
// and deletes —: each one's primitive joins the manifest and leaves it with its last source, where
// the manifest, its finder and the templates kept every one, its tree and nodes, for the session.
test('sources of primitives of their own joined and let go leave the manifest as it opened', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    rt.context.readPage = async () => new Uint32Array([0, 1, 2])
    const { primitives } = rt.context.metadata,
      opened = [...primitives]
    const gone: WeakRef<object>[] = []
    // Each joined and let go in a call of its own: once it returns, the test names nothing of it.
    const joinAndLetGo = async (k: number) => {
      assert.equal((await world.join(1, primitive(8 + k, `fresh-${k}`), true)).refused, undefined)
      const source = rt.layout.selectionRoots.at(-1)!.pages[0].drawSource!
      const joined = sourcePrimitive(rt, source)!
      assert.ok(primitives.includes(joined), 'its primitive joins the manifest')
      gone.push(new WeakRef(joined))
      releaseWebgpuPlacements(rt, source)
      assert.deepEqual(primitives, opened, 'and leaves it with its source, the others as they were')
      assert.equal(sourcePrimitive(rt, source), undefined, 'found no more')
    }
    for (let k = 0; k < 6; k++) await joinAndLetGo(k)
    const [held] = opened
    assert.equal(rt.setup.collector.primitiveOf({ meshes: 7 }), held, 'the one opened, found')
    // A primitive of the ranks of one let go joins as any other: none of the same ranks drawn from
    // other pages is held any more.
    const after = primitive(8, 'after')
    assert.equal((await world.join(1, after)).refused, undefined)
    const again = rt.layout.selectionRoots.at(-1)!.pages[0].drawSource!
    assert.equal(sourcePrimitive(rt, again), after, 'joined, found')
    assert.deepEqual(primitives, [...opened, after])
    const collected = await collectUntil(() => gone.every((ref) => ref.deref() === undefined))
    assert.ok(collected, 'nothing reaches the primitives let go')
  } finally {
    world.dispose()
  }
})

test('a source the session opened with lets its pages go the same way', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    const { setup } = rt
    const forgotten: string[] = []
    rt.context.forgetPages = (urls) => void appendAll(forgotten, urls)
    const [opened] = rt.layout.selectionRoots
    const [page] = opened.pages
    assert.equal(setup.bootstrapKey[setup.tracking.keyOf(page)], 1, 'covered from the open')
    releaseWebgpuPlacements(rt, page.drawSource!)
    assert.equal(setup.bootstrapKey[setup.tracking.keyOf(page)], 0, 'its holder gone')
    assert.deepEqual(forgotten, [page.url])
    assert.ok(!setup.sourceBytes.has(page.url) && !page.array)
  } finally {
    world.dispose()
  }
})

test('a source joined is among what the session draws until it is let go', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    rt.context.readPage = async () => new Uint32Array([0, 1, 2])
    const [opened] = rt.context.draws
    assert.equal((await world.join(1, primitive(8, 'fresh'))).refused, undefined)
    const joined = rt.layout.selectionRoots.at(-1)!.pages[0].drawSource!
    // The list the scene's materials are read from (`../../api/materialApi.ts`).
    assert.deepEqual(rt.context.draws, [opened, joined], 'listed once it joined')
    releaseWebgpuPlacements(rt, joined)
    assert.deepEqual(rt.context.draws, [opened], 'let go, listed no more')
    releaseWebgpuPlacements(rt, joined)
    assert.deepEqual(rt.context.draws, [opened], 'let go twice, nothing else leaves')
  } finally {
    world.dispose()
  }
})

// A mesh given another material draws the same primitive from a new source: the old one, let go,
// leaves its pages to it — covered, pooled and at hand as before —, and only its own records leave
// (`PageRec.left`), its surface out of the census, the new one's in since it joined.
test('a source whose primitive another draws lets its records go and leaves the pages to it', async () => {
  const world = await session(1)
  try {
    const { rt } = world
    const { setup } = rt
    const forgotten: string[] = []
    rt.context.forgetPages = (urls) => void appendAll(forgotten, urls)
    const [opened] = rt.context.draws
    assert.equal((await world.join(1)).refused, undefined)
    const [page] = rt.layout.selectionRoots[0].pages,
      [shared] = rt.layout.selectionRoots.at(-1)!.pages
    assert.equal(shared.url, page.url, 'the same primitive, in another surface')
    const census = rt.vis.shadeCensus!
    assert.ok([...census.surfaces].includes(shared.material), 'counted by the census once joined')
    const worn = page.material,
      [root] = rt.layout.selectionRoots
    releaseWebgpuPlacements(rt, opened)
    assert.deepEqual(rt.context.draws, [shared.drawSource], 'the old source drawn no more')
    assert.equal(setup.bootstrapKey[setup.tracking.keyOf(page)], 1, 'still covered')
    assert.ok(setup.coverUrls.has(page.url) && setup.sourceBytes.has(page.url), 'still pooled')
    assert.deepEqual(forgotten, [], 'nothing out of the catalogue')
    assert.ok(page.left && !shared.left, 'the old records alone leave')
    assert.ok(
      root.left && !rt.layout.selectionRoots.at(-1)!.left,
      'its root let go for good, the one drawn not',
    )
    const surfaces = [...census.surfaces]
    assert.ok(!surfaces.includes(worn) && surfaces.includes(shared.material))
    assert.ok(
      page.material !== worn && root.worn === undefined,
      'its surface let go, by its records and its root',
    )
    assert.ok(rt.layout.selectionRoots.at(-1)!.worn, 'the one drawn keeps its own')
  } finally {
    world.dispose()
  }
})
