// A cell file held under an actor asks its placements' geometry while it waits for its cell
// (`heldWarm.ts`), as a warming actor does and bounded as it is: the placements the drawn view
// sees, a primitive once through its nearest placement, the pages of its first bundles past its
// root cover, the coarsest levels first, asked again once the residency spent the ask; in turn —
// those asked longest ago first, then the nearest —, `PREFETCH_BUNDLES` bundles running at most;
// none once it is held no more, nor while the warm-up is off — so the image its cell swaps in
// draws its sources from finer pages than their roots, and a flight past many held files asks no
// more than one warming actor does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { warmHeldFiles } from './heldWarm.ts'
import { PREFETCH_BUNDLES } from './hlodWarmBundles.ts'
import { prefetchLog, viewAhead } from './hlodWarmView.fixture.ts'
import { IDENTITY_WORLD } from '../../session/host/matrixElements.ts'
import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'

type Page = { parentError: number | null; streamUrl: string; level: number }

/** A primitive's root page in bundle `root`, then a page in each of `bundles`, coarsest first. */
const primitive = (root: string, ...bundles: string[]): Page[] => [
  { parentError: null, streamUrl: root, level: bundles.length },
  ...bundles.map((streamUrl, k) => ({
    parentError: 1,
    streamUrl,
    level: bundles.length - 1 - k,
  })),
]

// A root page in its bundle; past it a finer level, then a coarser one, each in its own bundle;
// and a page the root's bundle holds, which the root cover holds with it.
const NEAR: Page[] = [
  { parentError: null, streamUrl: 'root', level: 2 },
  { parentError: 1, streamUrl: 'fine', level: 0 },
  { parentError: 1, streamUrl: 'coarse', level: 1 },
  { parentError: 1, streamUrl: 'root', level: 1 },
]
// A primitive whose pages past its root fill a warming actor's bundles alone.
const WIDE = primitive('wide', ...Array.from({ length: PREFETCH_BUNDLES }, (_, k) => `wide${k}`))
const BEHIND = primitive('behind', 'behind0')
const FAR = primitive('far', 'far0')

/** A placement of a primitive of `pages`, its pages packed from `packedBase`, a 2 m box whose far
 *  side lies at `z` along the view axis. */
const placed = (pages: readonly Page[], packedBase: number, z: number) => ({
  ...{ pages, packedBase, world: IDENTITY_WORLD },
  ...{ localBox: Float64Array.of(-1, -1, z - 1, 1, 1, z), worldBox: new Float64Array(BOX_VALUES) },
})

/** A runtime over the placements `roots`, those `holding` names held, its residency's prefetch
 *  logged (`prefetchLog`): `image` runs its held files' warm-up, `running` counts the bundles its
 *  asks running hold. */
function heldRuntime(roots: ReturnType<typeof placed>[], holding: Set<number>) {
  const log = prefetchLog()
  const world = { heldPlacements: (visit: (w: number) => void) => holding.forEach(visit) }
  const bundleOf = new Map<number, string>()
  for (const { pages, packedBase } of roots)
    pages.forEach((page, rank) => bundleOf.set(packedBase + rank, page.streamUrl))
  const running = () => {
    const bundles = new Set<string | undefined>()
    log.asked.forEach(([pages], k) => {
      if (log.asks[k].left > 0) for (const page of pages) bundles.add(bundleOf.get(page))
    })
    return bundles.size
  }
  const { setup, selectionUniforms, gate } = viewAhead()
  const rt = {
    context: {} as Record<string, unknown>,
    setup,
    layout: { selectionRoots: roots },
    services: { residency: { prefetch: log.prefetch } },
    run: { selectionUniforms, gate, gpuSelection: { world } as { world?: typeof world } },
  }
  return { ...log, rt, world, running, image: () => warmHeldFiles(rt as never) }
}

test('held placements in view ask in turn, a primitive once at its nearest, one actor’s bundles running at most', () => {
  // The near primitive at 2 m and again at 19 m, the behind one 3 m back, the wide one at 5 m;
  // the far one at 10 m, held from the second image.
  const holding = new Set([0, 1, 2, 3])
  const roots = [
    placed(NEAR, 100, -2),
    placed(NEAR, 300, -19),
    placed(BEHIND, 400, 4),
    placed(WIDE, 200, -5),
    placed(FAR, 500, -10),
  ]
  const { asked, asks, running, image: warm } = heldRuntime(roots, holding)
  const image = () => {
    warm()
    assert.ok(running() <= PREFETCH_BUNDLES, 'never more than one actor’s bundles running')
  }
  image()
  assert.deepEqual(
    asked,
    [[[102, 101], 5]],
    'the near one at its nearest, the coarser first; none behind; no room for the wide one past it',
  )
  holding.add(4)
  image()
  assert.equal(asked.length, 1, 'the wide one next in turn waits for room, the far one behind it')
  asks[0].left = 0
  image()
  assert.deepEqual(
    asked[1],
    [Array.from({ length: PREFETCH_BUNDLES }, (_, k) => 201 + k), 5],
    'spent: the wide one, never asked, before the near one again; the far one waits',
  )
  image()
  assert.equal(asked.length, 2, 'no room left: nothing asked')
  asks[1].left = 0
  image()
  assert.deepEqual(asked[2], [[501, 102, 101], 5], 'the far one, never asked, then the near one')
  asks[2].left = 0
  holding.clear()
  image()
  assert.equal(asked.length, 3, 'held no more: nothing asked')
})

test('the warm-up off, or no world DAG, lets the held files’ asks go: on again, they ask at once', () => {
  const { asked, rt, world, image } = heldRuntime([placed(NEAR, 100, -2)], new Set([0]))
  image()
  assert.equal(asked.length, 1, 'the near one asks')
  rt.context.hlodWarmupGeometry = false
  image()
  rt.context.hlodWarmupGeometry = true
  image()
  assert.equal(asked.length, 2, 'its geometry off then on: its ask let go, asked again')
  rt.run.gpuSelection.world = undefined
  image()
  rt.run.gpuSelection.world = world
  image()
  assert.equal(asked.length, 3, 'no world DAG then one again: its ask let go, asked again')
})

test('two runtimes over the same pages each ask their own residency, in the same image', () => {
  const one = heldRuntime([placed(NEAR, 100, -2)], new Set([0])),
    other = heldRuntime([placed(NEAR, 100, -2)], new Set([0]))
  one.image()
  other.image()
  assert.deepEqual([one.asked, other.asked], [[[[102, 101], 5]], [[[102, 101], 5]]], 'both ask')
})
