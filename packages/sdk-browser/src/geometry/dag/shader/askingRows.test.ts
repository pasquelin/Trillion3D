// A row waiting on its hand-over is walked by the camera's cut alone, for the pages its view asks,
// and never drawn (`askingWgsl.ts`, `levelWgsl.ts`): it enters queue 0 behind the roots from the
// host's list, its root read from its entry — its root word stays empty for every other reader —,
// its entries tagged down the levels, its leaves asking their pages and listing none as candidates,
// none of it held for the post pass. The shipped kernel's functions run in JavaScript over stubs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DAG_SELECTION_SHADER } from './selectionShader.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { ASK_ROW } from './askingWgsl.ts'
import { FRAME_COUNTERS } from './floorWgsl.ts'
import { CAMERA_DESCENT } from './descentShape.ts'
import { dagLevelWgsl } from './levelWgsl.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'

/** The test bit of a descent entry (`viewsWgsl.ts`): the entry's node is tested as a root. */
const ENTRY_TEST = 0x80000000
const BOX_SEEN = 1,
  BOX_OCCLUDED = 2

test('a row waiting on its hand-over enters queue 0 from the host’s list: its root to be tested, its placement tagged; none past the list', () => {
  const work = new Uint32Array(32)
  work.set([7, 300, 9, 400], 10)
  const put: number[][] = []
  const run = shaderRun<{ openAsked(at: number, k: number): void }>(
    DAG_SELECTION_SHADER,
    ['openAsked'],
    {
      ...{ cutView: { askCount: 2 }, work, queueEntries: () => 100 },
      counterBase: () => 10 - FRAME_COUNTERS,
      putEntry: (at: number, entry: number, w: number) => put.push([at, entry >>> 0, w >>> 0]),
    },
  )
  for (const k of [0, 1, 2]) run.openAsked(5 + k, k)
  assert.deepEqual(put, [
    [5, (300 | ENTRY_TEST) >>> 0, (7 | ASK_ROW) >>> 0],
    [6, (400 | ENTRY_TEST) >>> 0, (9 | ASK_ROW) >>> 0],
  ])
})

/** The level's steps over stubs, the running entry an asking row's or not: what each calls. */
function level(asking: boolean, sight = BOX_SEEN) {
  const calls: (string | number)[][] = []
  const node = { minimum: [0, 0, 0], maximum: [1, 1, 1], childCount: 2, pageCount: 3, firstPage: 4 }
  const run = shaderRun<{
    testRoot(dst: number, w: number): void
    acceptNode(dst: number, index: number, node: object, w: number): void
    depositLeaf(node: object, w: number): void
  }>(DAG_SELECTION_SHADER, ['testRoot', 'acceptNode', 'depositLeaf'], {
    ...{ askingRow: asking, askedRoot: 42, deformReach: 0, BOX_SEEN, BOX_OCCLUDED },
    ...{ out: { frustumRejected: 0 }, atomicAdd: () => 0, filteredOut: () => false },
    ...{ rootOf: () => NO_INDEX, nodeAt: (i: number) => (calls.push(['node', i]), node) },
    ...{ markOf: () => 0, markReach: () => 0, outsideDrawDistance: () => false },
    ...{ outsideRootParent: () => false, outsideClipPlane: () => false },
    ...{ outsideFrustum: () => false, sightOf: () => sight },
    postNode: (first: number) => void calls.push(['post', first]),
    queueAppend: (_dst: number, first: number, _n: number, w: number) =>
      void calls.push(['queued', first, w >>> 0]),
    ...{ pageBaseOf: () => 10, leafPriority: () => 1, viewWorld: () => 0, leafLoaded: () => true },
    // A page's cluster record, which its residency is read at (`recordWgsl.ts`): the page itself.
    infoOf: (i: number) => i,
    requestPage: (first: number) => void calls.push(['asked', first]),
    candAppend: (first: number) => void calls.push(['candidate', first]),
  })
  return { run, calls, node }
}

test('its root is read from its entry and never held for the post pass', () => {
  const seen = level(true)
  seen.run.testRoot(0, 3)
  assert.deepEqual(seen.calls, [
    ['node', 42],
    ['queued', 42, (3 | ASK_ROW) >>> 0],
  ])
  const hidden = level(true, BOX_OCCLUDED)
  hidden.run.testRoot(0, 3)
  assert.deepEqual(hidden.calls, [['node', 42]], 'the previous pyramid hiding it, nothing held')
  const shown = level(false, BOX_OCCLUDED)
  shown.run.testRoot(0, 3)
  assert.deepEqual(
    shown.calls,
    [
      ['node', NO_INDEX],
      ['post', NO_INDEX],
    ],
    'a shown root is held',
  )
})

test('its nodes carry its tag down the levels, and its leaves ask their pages and list none', () => {
  for (const asking of [true, false]) {
    const { run, calls, node } = level(asking)
    run.acceptNode(0, 8, node, 3)
    run.depositLeaf(node, 3)
    const tag = asking ? ASK_ROW : 0
    const listed = asking ? [] : [['candidate', 14]]
    assert.deepEqual(calls, [['queued', 8, (3 | tag) >>> 0], ['asked', 14], ...listed], `${asking}`)
  }
})

test('a descent beside the camera’s — the shadows’, the imprints’ — holds no asking row', () => {
  const beside = dagLevelWgsl({ ...CAMERA_DESCENT, views: true, asking: undefined }).text
  const camera = dagLevelWgsl(CAMERA_DESCENT).text
  assert.ok(camera.includes('readAsking(') && camera.includes('!askingRow'))
  assert.ok(!beside.includes('askingRow') && !beside.includes('askedRoot'))
})
