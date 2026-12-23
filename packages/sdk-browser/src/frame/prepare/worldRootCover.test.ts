// The held HLOD cells' roots in the WebGPU cut's cover: each joins it while its cell holds it, until the
// backend ends. On the cook’s world, served.
import test from 'node:test'
import assert from 'node:assert/strict'
import { withWorldRoot } from './worldRoot.ts'
import { coverHeldRoots } from './heldCover.ts'
import { placed, scene } from './worldRoot.fixture.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import type { BundleMove } from '../../geometry/hlod/worldBundles.ts'

test("a held cell's roots gain a holder while it holds them, until the backend ends", async (t) => {
  const { context, hold, opaque } = await scene(t)
  const roots = [placed(opaque)] as unknown as ClusterRoot<PageRec>[]
  const { roots: selectionRoots } = withWorldRoot(
    { roots, allPages: [], requests: new Map() },
    context,
  )
  const told: [string[], boolean][] = []
  const holdCover = (pages: readonly PageRec[], held: boolean) =>
    void told.push([pages.map((page) => page.url), held])
  let woken = 0
  const ends = new AbortController()
  const rt = {
    ...{ context, layout: { selectionRoots }, signal: ends.signal },
    run: { gate: { resourcesChanged: () => woken++ } },
  }
  const refused: boolean[] = []
  coverHeldRoots(
    rt as unknown as Parameters<typeof coverHeldRoots>[0],
    { holdCover },
    { refuse: (_pages, value) => void refused.push(value) },
  )
  // Cell 0 holds root pages 1 and 3 (the table's `hlod`): every cluster of each joins the cover with
  // its cell — bundle 1's HLOD 1 root, and bundle 3's level 0 cluster beside it.
  const copiesOf = (bundle: number) =>
    selectionRoots[1].pages.filter(({ holder }) => holder === bundle).map(({ url }) => url)
  const [one, three] = [copiesOf(1), copiesOf(3)]
  assert.deepEqual([one.length, three.length], [1, 1])
  await hold.hold(0)
  assert.deepEqual(told, [
    [one, true],
    [three, true],
  ])
  assert.equal(woken, 2, 'the next image asks for them, for each root page')
  hold.release(0)
  assert.deepEqual(told.slice(2), [
    [one, false],
    [three, false],
  ])
  await hold.hold(0)
  ends.abort()
  assert.deepEqual(told.slice(-2), [
    [one, false],
    [three, false],
  ])
  hold.release(0)
  await hold.hold(0)
  assert.equal(told.length, 8, 'nothing followed past the end')
  assert.ok(
    refused.every((value) => !value),
    'a bundle held is never given up: only taken back',
  )
})

// Load at best: a bundle whose read is refused for good leaves the cover and is given up, so the
// readable roots of its cell's actor draw without its own; a cell holding it anew takes it back.
test('a bundle refused for good leaves the cover and is given up; held anew, it is taken back', () => {
  let tell = (_bundle: number, _move: BundleMove) => {}
  const world = {
    watch: (watcher: typeof tell) => ((tell = watcher), () => {}),
    held: () => [],
  }
  const pages = [
    { url: 'r0', holder: 5 },
    { url: 'r1', holder: 5 },
    { url: '', holder: 5 }, // a cluster no surface wears: no page to hold
  ] as unknown as PageRec[]
  const root = { hlod: { cell: 0, layer: 1 }, pages }
  const rt = {
    ...{ context: { worldRoots: world }, layout: { selectionRoots: [root] } },
    ...{ signal: new AbortController().signal, run: { gate: { resourcesChanged() {} } } },
  }
  const covered: boolean[] = [],
    refused: boolean[] = []
  coverHeldRoots(
    rt as unknown as Parameters<typeof coverHeldRoots>[0],
    { holdCover: (_pages, held) => void covered.push(held) },
    {
      refuse: (given, value) =>
        void refused.push(
          given.length === 2 && given.every((page, at) => page === pages[at]) && value,
        ),
    },
  )
  for (const move of ['held', 'failed', 'held', 'released'] as const) tell(5, move)
  assert.deepEqual(covered, [true, false, true, false], 'in the cover while held, out once failed')
  assert.deepEqual(
    refused,
    [false, true, false],
    'given up once failed, taken back once held anew; a release gives nothing up',
  )
})
