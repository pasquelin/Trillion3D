// Two sources of one primitive the session does not hold join it at once: one geometry worn in two
// materials. The one refused while the other is on its way leaves it the pages it brought
// (`letRefusedPagesGo`), no home laid out for them nor holder taken: the one that lands asks both
// (`growCatalogue`, `holdCatalogueCover`), the last refused lets them go (`joinEnded`). Where each
// left them to the other, the census counted them housed for the session, and the next source of the
// primitive joined with no page of it in the pool.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { rowSource } from './classMove.fixture.ts'
import { addWebgpuPlacements } from './webgpuAppend.ts'
import { releaseWebgpuPlacements } from './webgpuRelease.ts'
import { startGrownCut } from '../growth/grownCutStart.ts'
import { adoptGrownCut } from '../webgpuGrownCut.ts'
import { leaveRootCover } from '../../frame/prepare/rootCover.ts'
import { primitive, session } from './appendSession.fixture.ts'
import { stepUntil, turns } from '../../../../../tests/kit/turns.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** A session whose host reads every page, and the joins of the primitive `fresh` it does not hold. */
async function freshJoins() {
  const world = await session(1)
  const { rt } = world,
    { setup } = rt,
    fresh = primitive(8, 'fresh')
  rt.context.readPage = async () => new Uint32Array([0, 1, 2])
  const forgotten: string[] = []
  rt.context.forgetPages = (urls) => void appendAll(forgotten, urls)
  const brought = () => setup.allPages.filter((rec) => rec.url === 'fresh')
  return {
    ...{ world, rt, setup, cache: rt.gpu.cache!, forgotten, brought },
    source: (color: number) => rowSource(G.basicSurface({ color, side: G.DOUBLE_SIDE }), 1, 8),
    /** What the join of `source` answers, the error it rejects with said. */
    join: (source: ReturnType<typeof rowSource>) =>
      addWebgpuPlacements(rt, source, fresh).catch(String),
    /** The holders of the page `fresh` in the cover. */
    holders: () => setup.bootstrapKey.holders[setup.tracking.keyOf(brought()[0])],
  }
}
type Joins = Awaited<ReturnType<typeof freshJoins>>

/** How the growth of the pool the two joins share fails, undone by what it returns. */
const GROWTH_FAILS = {
  refused({ setup }: Joins) {
    const { geometryPoolFor } = setup
    setup.geometryPoolFor = () => undefined as never
    return () => void (setup.geometryPoolFor = geometryPoolFor)
  },
  thrown({ cache }: Joins) {
    const { resizedBytes } = cache
    cache.resizedBytes = () => {
      throw new Error('no memory')
    }
    return () => void (cache.resizedBytes = resizedBytes)
  },
}

for (const [how, fails] of Object.entries(GROWTH_FAILS))
  test(`two joins of one new primitive whose shared growth of the pool is ${how} let its pages go, and it joins again`, async () => {
    const joins = await freshJoins(),
      { setup, cache, brought, join, source } = joins
    try {
      const undo = fails(joins)
      const answers = await Promise.all([join(source(0xff)), join(source(0xff00))])
      undo()
      for (const answer of answers) assert.match(answer!, /size of the page pool|no memory/)
      assert.equal(brought().length, 2, 'both taken by the catalogue')
      assert.ok(!setup.census.unitWidths.has('fresh'), 'counted as housed no more')
      assert.ok(!setup.coverUrls.has('fresh') && !setup.rootUrls.has('fresh'), 'out of the cover')
      assert.ok(joins.forgotten.includes('fresh'), "out of the streamer's catalogue")
      assert.equal(joins.holders(), 0, 'no holder taken')
      assert.equal(await join(source(0xff0000)), undefined, 'asked again, it joins')
      assert.ok(cache.get('fresh'), 'its page in the pool')
      assert.equal(joins.holders(), 1, 'covered by it')
    } finally {
      joins.world.dispose()
    }
  })

/** A join of `fresh` whose growth of the pool fails once a second join of it, `second`, was taken by
 *  the catalogue and waits for a growth of its own: what each answers. */
async function failedAhead(joins: Joins, second: ReturnType<typeof rowSource>) {
  const { cache, brought, join, source } = joins,
    { resize } = cache
  let fail!: (error: Error) => void
  const failure = new Promise<string[]>((_, reject) => (fail = reject))
  let growing = false
  cache.resize = () => {
    cache.resize = resize
    growing = true
    return failure
  }
  const first = join(source(0xff))
  await stepUntil(() => growing, 200, turns, 1)
  const waiting = join(second)
  await stepUntil(() => brought().length === 2, 200, turns, 1)
  fail(new Error('no memory'))
  return Promise.all([first, waiting])
}

test('a join that lands after another of its primitive failed ahead of it has the page in the pool, covered until it leaves', async () => {
  const joins = await freshJoins(),
    { rt, setup, cache, holders } = joins
  try {
    const second = joins.source(0xff00)
    assert.deepEqual(await failedAhead(joins, second), ['Error: no memory', undefined])
    assert.ok(cache.get('fresh') && cache.isPinned('fresh'), 'in the pool, pinned')
    assert.equal(holders(), 1, 'covered by the join that landed')
    startGrownCut(rt)
    await rt.growth?.making
    assert.ok(adoptGrownCut(rt), 'its root joined the cut')
    releaseWebgpuPlacements(rt, second)
    assert.equal(holders(), 0, 'its holder let go as it leaves')
    assert.ok(!setup.coverUrls.has('fresh') && !cache.holds('fresh'), 'out of the cover and pool')
  } finally {
    joins.world.dispose()
  }
})

test('two joins of one new primitive that land give its page one holder', async () => {
  const joins = await freshJoins(),
    { join, source } = joins
  try {
    const answers = await Promise.all([join(source(0xff)), join(source(0xff00))])
    assert.deepEqual(answers, [undefined, undefined])
    assert.equal(joins.holders(), 1)
    assert.ok(joins.cache.get('fresh'), 'in the pool')
  } finally {
    joins.world.dispose()
  }
})

// The second, blended, waits for the transparent pass before the catalogue takes its records: once
// refused there, it lets go of what the first one brought. Mutant: the roots of the first not kept
// for it, red.
test('a join refused before the catalogue lets go of the pages another one refused left it', async () => {
  const joins = await freshJoins(),
    { rt, setup, join, source } = joins
  try {
    const undo = GROWTH_FAILS.refused(joins)
    let mounted!: (made: boolean) => void
    rt.blendState.mounting = new Promise<boolean>((settle) => (mounted = settle))
    const glass = G.basicSurface({ transparent: true, opacity: 0.5 })
    const waiting = join(rowSource(glass, 1, 8))
    assert.match((await join(source(0xff)))!, /size of the page pool/)
    undo()
    mounted(false)
    assert.match((await waiting)!, /refused the transparent pass/)
    rt.blendState.mounting = undefined
    assert.equal(joins.brought().length, 1, 'the first alone taken by the catalogue')
    assert.ok(!setup.census.unitWidths.has('fresh') && !setup.coverUrls.has('fresh'), 'let go')
  } finally {
    joins.world.dispose()
  }
})

test('a root page given up at the opening does not refuse the next source of its primitive', async () => {
  const joins = await freshJoins(),
    { rt, setup, cache, brought, join, source } = joins
  try {
    assert.equal(await join(source(0xff)), undefined)
    startGrownCut(rt)
    await rt.growth?.making
    adoptGrownCut(rt)
    // The host could not read the page: it leaves the cover and is given up (`leaveOut`).
    const page = brought()[0]
    cache.unpin('fresh')
    cache.unload('fresh')
    setup.sourceBytes.delete('fresh')
    leaveRootCover(setup, rt.services.residencySets, [page])
    rt.services.residency.refuse([page])
    rt.context.readPage = async () => {
      throw new Error('404')
    }
    assert.equal(await join(source(0xff00)), undefined, 'joined without the page given up')
  } finally {
    joins.world.dispose()
  }
})
