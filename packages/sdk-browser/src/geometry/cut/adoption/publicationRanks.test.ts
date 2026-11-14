// The publication at a compaction of the session's ranks (`publicationRanks.ts`): the pages of the
// roots let go leave every view's differences as any page leaves, then the lists take the new packed
// ranks in place — the closure, the pending pages, every view's desired and shown lists — and the
// next readback naming the same pages at their new ranks is held: renumbered, never reset. The
// readbacks the views adopted, at the ranks before, are let go: the streaming reads none of them.
import test from 'node:test'
import assert from 'node:assert/strict'
// The asked cut's lists live in the module's arena (`./publication.ts`).
import '../../../wasm/sdkWasm.fixture.ts'
import { createWebgpuCutPublication } from './publication.ts'
import { createCutDelta, type CutDelta } from './delta.ts'
import { createRankList, type RankList } from './copyRanks.ts'
import { fixturePages, fixtureTotals, fixtureUniforms, peekOnly } from './adopter.fixture.ts'
import { createGroupClosure } from '../groupClosure.ts'
import { packedRenumbering, renumberHeld, renumberingOf } from '../../../placement/ranks/rankMap.ts'
import type { WebgpuPagesCore } from '../../../frame/backend/runtime.ts'
import type { WebgpuResidencySets } from '../../residency/sets.ts'
import type { GpuCut } from '../../../gpu/core/selection.ts'
import type { PageRec } from '../../selection/types.ts'
import { appendAll } from '../../../../../math/src/sequence/lists.ts'

/** A readback asking `asked` and drawing `drawn`, a new object each call. */
const readback = (asked: number[], drawn: number[]) =>
  ({
    uniforms: fixtureUniforms(),
    result: {
      pageIds: asked,
      pageCount: asked.length,
      requests: { pages: [], counts: [], priorities: [], count: 0 },
      drawablePageIds: drawn,
      frustumRejected: 0,
      lodLevel: 0,
      occluded: 0,
      postHidden: 0,
      ...fixtureTotals(),
    },
    worldRevision: 0,
  }) as unknown as GpuCut

const ranksOf = (list: RankList) => Array.from(list.ids.subarray(0, list.count))
const urlsOf = (pages: readonly PageRec[]) => pages.map(({ url }) => url)
const exitsOf = (delta: CutDelta) => Array.from(delta.exited.subarray(0, delta.exitedCount))

/** Two roots of two pages each, packed 0-1 and 2-3, the last page awaiting its bytes; the main
 *  view adopting its readbacks, a persistent view beside it holding a cut of the second root's. */
function bench() {
  const packedPages = fixturePages(4)
  packedPages[3].array = undefined
  const cut = { now: null as GpuCut | null }
  const run = {
    desired: [] as PageRec[],
    desiredPacked: createRankList(),
    shown: [] as PageRec[],
    shownPacked: createRankList(),
    selectionUniforms: fixtureUniforms(),
    gpuSelection: peekOnly(() => cut.now),
    cutEpoch: 0,
  }
  const left = { cut: [] as number[], drawn: [] as number[] }
  const residencySets = {
    applyCut: (delta: CutDelta) => void appendAll(left.cut, exitsOf(delta)),
    applyDrawn: (delta: CutDelta) => void appendAll(left.drawn, exitsOf(delta)),
  } as unknown as WebgpuResidencySets
  const aside = {
    desired: [] as PageRec[],
    desiredPacked: createRankList(),
    shown: [] as PageRec[],
    shownPacked: createRankList(),
  }
  const persistent = {
    cut: {
      asked: createCutDelta(packedPages, aside.desired, aside.desiredPacked),
      drawn: createCutDelta(packedPages, aside.shown, aside.shownPacked),
      adopted: undefined as GpuCut | undefined,
    },
  }
  const main = {}
  const layout = {
    packedPages,
    gpuWanted: [],
    clusters: { watchTouched: () => {}, pageIndexOf: () => undefined },
  }
  const rt = {
    run,
    views: { main, active: main, persistent: [persistent] },
    layout,
  } as unknown as WebgpuPagesCore
  const closure = createGroupClosure(
    [],
    { baseOfRoot: new Int32Array(0), packedCount: 0 },
    packedPages,
  )
  const publication = createWebgpuCutPublication(rt, residencySets, closure)
  /** The main view adopts the readback of `asked` and `drawn`: whether its lists moved. */
  const adopt = (asked: number[], drawn: number[]) => {
    cut.now = readback(asked, drawn)
    return publication.adoptGpuCut()
  }
  return { packedPages, run, aside, persistent, layout, publication, adopt, left, cut, rt }
}

/** The first root let go: its pages 0 and 1 leave, the second root's 2 and 3 take 0 and 1. */
function firstRootLetGo() {
  const roots = renumberingOf(2, (old) => old === 1)
  return {
    roots,
    packed: packedRenumbering(roots, [0, 2], () => 2, 4),
    items: renumberingOf(0, () => true),
  }
}

test('every view keeps its pages at their new ranks, the pages let go leaving as any page leaves', () => {
  const { packedPages, run, aside, persistent, layout, publication, adopt, left } = bench()
  assert.equal(adopt([0, 2, 3], [0, 3]), true)
  persistent.cut.asked.apply([2, 3])
  persistent.cut.drawn.apply([3])
  assert.deepEqual(urlsOf(publication.cutPending.records), ['p3'], 'its bytes awaited')
  renumberHeld(layout, firstRootLetGo())
  // The catalogue follows, as the layout's lists do (`compactSession`).
  packedPages.splice(0, 2)
  assert.deepEqual([left.cut, left.drawn], [[0], [0]], 'the page let go left, at its old rank')
  assert.deepEqual(
    [ranksOf(run.desiredPacked), urlsOf(run.desired)],
    [
      [0, 1],
      ['p2', 'p3'],
    ],
  )
  assert.deepEqual([ranksOf(run.shownPacked), urlsOf(run.shown)], [[1], ['p3']])
  assert.deepEqual(
    [ranksOf(aside.desiredPacked), urlsOf(aside.desired)],
    [
      [0, 1],
      ['p2', 'p3'],
    ],
  )
  assert.deepEqual([ranksOf(aside.shownPacked), urlsOf(aside.shown)], [[1], ['p3']])
  // The awaited page is named at its new rank: its bytes arriving there settle it.
  packedPages[1].array = new Uint32Array(3)
  publication.cutPending.touch(1)
  assert.deepEqual(publication.cutPending.records, [], 'held by the closure at its new rank')
  // The next readback names the same pages at their new ranks: nothing leaves, nothing enters.
  const heard = left.cut.length + left.drawn.length
  assert.equal(adopt([0, 1], [1]), false, 'the lists held')
  assert.equal(left.cut.length + left.drawn.length, heard, 'no set stirred')
})

test('the readbacks the views adopted, at the ranks before, are let go: the streaming reads none until the next', () => {
  const { packedPages, persistent, layout, publication, adopt, cut } = bench()
  adopt([0, 2, 3], [0, 3])
  persistent.cut.adopted = readback([2, 3], [3])
  assert.equal(publication.viewReadbacks().cuts.length, 2, 'both views’ readbacks read')
  renumberHeld(layout, firstRootLetGo())
  packedPages.splice(0, 2)
  // The cut made over the roots that stay has landed no readback yet.
  cut.now = null
  publication.adoptGpuCut()
  assert.equal(persistent.cut.adopted, undefined, 'the aside one')
  assert.deepEqual(publication.viewReadbacks().cuts, [], 'none at the ranks before')
  // The next readback is the main view's again.
  adopt([0, 1], [1])
  assert.equal(publication.viewReadbacks().cuts.length, 1)
})

// A capture draws a view of its own while it lasts, neither the main view nor a persistent one
// (`captureAside`): a compaction meanwhile renumbers its cut as theirs, its readback let go.
test('the cut of a capture under way follows a compaction as every view’s does', () => {
  const { packedPages, run, aside, persistent, layout, rt } = bench()
  const { views } = rt as unknown as {
    views: { main: object; active: object; persistent: object[] }
  }
  // The view beside is the capture's, drawn: the main view's run is its own, aside.
  views.persistent.length = 0
  Object.assign(views.main, { run })
  views.active = persistent
  persistent.cut.asked.apply([2, 3])
  persistent.cut.drawn.apply([3])
  persistent.cut.adopted = readback([2, 3], [3])
  renumberHeld(layout, firstRootLetGo())
  packedPages.splice(0, 2)
  assert.deepEqual(
    [ranksOf(aside.desiredPacked), urlsOf(aside.desired)],
    [
      [0, 1],
      ['p2', 'p3'],
    ],
  )
  assert.deepEqual([ranksOf(aside.shownPacked), urlsOf(aside.shown)], [[1], ['p3']])
  assert.equal(persistent.cut.adopted, undefined, 'its readback at the ranks before let go')
})
