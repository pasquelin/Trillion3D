// Publication of a view drawn beside the main one (#1483): its readback ages the lists once, and
// republishing the same cut stirs nothing, since what is published is a difference.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { createWebgpuCutPublication } from './publication.ts'
// The asked cut's lists live in the module's arena (`./publication.ts`).
import '../../../wasm/sdkWasm.fixture.ts'
import { fixturePages, fixtureTotals, fixtureUniforms } from './adopter.fixture.ts'
import type { CutDelta } from './delta.ts'
import { createRankList, type RankList } from './copyRanks.ts'
import type { WebgpuPagesCore } from '../../../frame/backend/runtime.ts'
import type { WebgpuResidencySets } from '../../residency/sets.ts'
import { createGroupClosure } from '../groupClosure.ts'
import type { ClusterRoot, PageRec } from '../../selection/types.ts'
import type { GpuCut } from '../../../gpu/core/selection.ts'

/** A readback naming `asked` and drawing `drawn`, a new object each call; its list holds `tail`
 *  past its count, as a reader's list holds what an earlier read left. */
const readback = (asked: number[], drawn: number[], tail: number[] = []) =>
  ({
    uniforms: fixtureUniforms(),
    result: {
      pageIds: [...asked, ...tail],
      pageCount: asked.length,
      requests: {
        pages: asked,
        counts: asked.map(() => 1),
        priorities: asked.map(() => 1),
        count: asked.length,
      },
      drawablePageIds: drawn,
      frustumRejected: 0,
      lodLevel: 0,
      occluded: 0,
      postHidden: 0,
      ...fixtureTotals(),
    },
    worldRevision: 0,
  }) as GpuCut

/** A view beside the main one is drawn, its readback `cut.now`; `capturing`: it is a capture;
 *  `cover`: the main view's bootstrap cover is known to the cache, and published at once. */
function banc(capturing = false, cover = false) {
  const packedPages = fixturePages(4)
  for (let i = 0; i < packedPages.length; i++) {
    packedPages[i].min = [0, 0, 0]
    packedPages[i].max = [0, 0, 0]
  }
  // One placement of the four clusters, laid out as `../../../frame/prepare/layout.ts` lays it.
  const root = { pages: packedPages, world: new Matrix4() } as unknown as ClusterRoot<PageRec>
  const cut = { now: null as GpuCut | null }
  const shadowChanges: number[] = []
  let resourceChanges = 0
  const run = {
    desired: [] as unknown[],
    desiredPacked: createRankList(),
    shown: [] as unknown[],
    shownPacked: createRankList(),
    selectionUniforms: fixtureUniforms(),
    gpuSelection: undefined,
    asideCut: { peek: () => cut.now },
    cutEpoch: 0,
    cutHeld: false,
    pagesEntered: null,
    pagesExited: null,
    gate: { resourcesChanged: () => resourceChanges++ },
  }
  /** What the residency sets actually received: differences, not lists. */
  const remue = { coupe: 0, dessinee: 0 }
  const compte = (delta: CutDelta) => delta.enteredCount + delta.exitedCount
  const residencySets = {
    applyCut: (delta: CutDelta) => (remue.coupe += compte(delta)),
    applyDrawn: (delta: CutDelta) => (remue.dessinee += compte(delta)),
    hostBytes: 0,
  } as unknown as WebgpuResidencySets
  const mainView = {},
    aside = {}
  const rt = {
    run,
    gpu: {},
    views: { main: mainView, active: aside, persistent: [] },
    capture: { capturing },
    lights: {
      store: { count: 1 },
      changes: { worldChanged: (min: number[]) => shadowChanges.push(min[0]) },
    },
    layout: {
      packedPages,
      recordOf: (packed: number) => packedPages[packed],
      gpuWanted: [packedPages[0]],
      selectionRoots: [root],
      placement: {
        baseOfRoot: Int32Array.from([0]),
        packedCount: packedPages.length,
      },
      clusters: {
        watchTouched: () => {},
        pageIndexOf: (rec: PageRec) => (cover ? packedPages.indexOf(rec) : undefined),
      },
    },
  } as unknown as WebgpuPagesCore
  const publication = createWebgpuCutPublication(
    rt,
    residencySets,
    createGroupClosure([], { baseOfRoot: new Int32Array(0), packedCount: 0 }, packedPages),
  )
  /** The view adopts `asked` and `drawn`, as its readback; the same object again for `same`. */
  const adopt = (asked: number[], drawn: number[], same = false, tail: number[] = []) => {
    if (!same) cut.now = readback(asked, drawn, tail)
    return publication.adoptViewCut()
  }
  return {
    publication,
    adopt,
    run,
    remue,
    shadowChanges,
    resourceChanges: () => resourceChanges,
    residencySets,
    mainView,
  }
}

const ranksOf = (list: RankList) => Array.from(list.ids.subarray(0, list.count))

test('a view ages its lists once per readback, and publishes its cut', () => {
  const { adopt, run } = banc()
  const avant = run.cutEpoch
  assert.equal(adopt([0, 1, 2], [0, 1]), true)
  assert.equal(adopt([0, 1, 2], [0, 1], true), false, 'the same readback is adopted once')
  assert.equal(run.cutEpoch, avant + 1, 'a single ageing for the readback')
  assert.deepEqual(
    run.desired.map((page) => (page as { url: string }).url),
    ['p0', 'p1', 'p2'],
  )
  assert.deepEqual(ranksOf(run.shownPacked), [0, 1], 'its drawn pages, rank by rank')
})

test('the bootstrap cover holds its packed ranks beside its records', () => {
  // A first readback asking the same cover is held and copies nothing: the ranks must already be
  // there, or a reader of the records beside them reads ranks of no placement.
  const { run } = banc(false, true)
  assert.equal(run.desired.length, 1)
  assert.deepEqual(ranksOf(run.desiredPacked), [0])
})

test('the camera cut moving stales no shadow page: the maps draw what the light cuts select', () => {
  const { adopt, shadowChanges, resourceChanges } = banc()
  adopt([0, 1, 2, 3], [0])
  adopt([0, 1, 2, 3], [1])
  adopt([0, 1, 2, 3], [0])
  assert.deepEqual(shadowChanges, [], 'no caster bound is declared for a camera cut change')
  assert.equal(resourceChanges(), 0, 'nor is the held frame woken for the shadows')
})

test('republishing the same cut stirs no set', () => {
  const { adopt, remue } = banc()
  adopt([0, 1, 2], [0, 1])
  const coupe = remue.coupe,
    dessinee = remue.dessinee
  assert.ok(coupe > 0 && dessinee > 0, 'the first publication did name pages')
  adopt([0, 1, 2], [0, 1])
  assert.equal(remue.coupe, coupe, 'the second neither enters nor exits a single page')
  assert.equal(remue.dessinee, dessinee)
})

test('a capture ranks its own wanted cut first: its packed ranks, at their count', () => {
  // The delta's buffer is swapped at each difference and longer than its live ranks (#1235).
  const { adopt, publication, run } = banc(true)
  adopt([0, 1, 2], [0])
  assert.deepEqual(ranksOf(run.desiredPacked), [0, 1, 2])
  adopt([3], [3])
  assert.deepEqual(ranksOf(run.desiredPacked), [3], 'the new cut, not a stale buffer')
  // The streaming reads the capture's readback apart, first; the main view has adopted none yet.
  const { cuts, first } = publication.viewReadbacks()
  assert.deepEqual([cuts.length, first?.result.pageIds], [0, [3]])
})

test('an image that adopted nothing new hands the same readbacks out, nothing made', () => {
  const { adopt, publication } = banc(true)
  adopt([0, 1, 2], [0])
  const handed = publication.viewReadbacks()
  assert.equal(publication.viewReadbacks(), handed, 'the same object, its list untouched')
  adopt([3], [3])
  const next = publication.viewReadbacks()
  assert.deepEqual(next.first?.result.pageIds, [3], 'a new readback: made again')
})

test('a view adopts the pages its readback counts, never the tail an earlier read left in its list', () => {
  const { adopt, run } = banc()
  adopt([1, 2], [1], false, [0, 3])
  assert.deepEqual(ranksOf(run.desiredPacked), [1, 2])
})
