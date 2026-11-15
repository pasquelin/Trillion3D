// A cell file held under an actor asks its placements' geometry while it waits for its cell
// (`heldWarm.ts`), as a warming actor does and bounded as it is: the placements the drawn view
// sees, nearest first, a primitive once through its nearest placement, the pages of its first
// bundles past its root cover, the coarsest levels first, `PREFETCH_BUNDLES` bundles an image at
// most, asked again once the residency spent the ask; none once it is held no more — so the image
// its cell swaps in draws its sources from finer pages than their roots, and a flight past many
// held files asks no more than one warming actor does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { warmHeldFiles } from './heldWarm.ts'
import { PREFETCH_BUNDLES } from './hlodWarmBundles.ts'

const IDENTITY = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)
/** A frustum that keeps what lies ahead of the eye, along -z: five planes that reject nothing. */
const AHEAD = Float64Array.from([0, 0, -1, 0, ...[1, 2, 3, 4, 5].flatMap(() => [0, 0, 0, 1])])

/** A placement of a primitive of `pages`, its pages packed from `packedBase`, a 2 m box whose far
 *  side lies at `z` along the view axis. */
const placed = (pages: object[], packedBase: number, z: number) => ({
  ...{ pages, packedBase, world: { elements: IDENTITY } },
  ...{ localBox: Float64Array.of(-1, -1, z - 1, 1, 1, z), worldBox: new Float64Array(6) },
})

test('held placements in view ask, nearest first, a primitive once, one actor’s bundles an image', () => {
  // A root page in its bundle; past it a finer level, then a coarser one, each in its own bundle;
  // and a page the root's bundle holds, which the root cover holds with it.
  const near = [
    { parentError: null, streamUrl: 'root', level: 2 },
    { parentError: 1, streamUrl: 'fine', level: 0 },
    { parentError: 1, streamUrl: 'coarse', level: 1 },
    { parentError: 1, streamUrl: 'root', level: 1 },
  ]
  // A primitive whose pages past its root fill a warming actor's bundles alone.
  const wide = [
    { parentError: null, streamUrl: 'wide', level: PREFETCH_BUNDLES },
    ...Array.from({ length: PREFETCH_BUNDLES }, (_, k) => ({
      parentError: 1,
      streamUrl: `wide${k}`,
      level: PREFETCH_BUNDLES - 1 - k,
    })),
  ]
  const behind = [
    { parentError: null, streamUrl: 'behind', level: 1 },
    { parentError: 1, streamUrl: 'behind0', level: 0 },
  ]
  // The near primitive at 2 m and again at 19 m, the behind one 3 m back, the wide one at 5 m.
  const roots = [
    placed(near, 100, -2),
    placed(near, 300, -19),
    placed(behind, 400, 4),
    placed(wide, 200, -5),
  ]
  const asked: [number[], number][] = [],
    spent: { left: number }[] = []
  let held = true
  const heldPlacements = (visit: (w: number) => void) => held && roots.forEach((_, w) => visit(w))
  const prefetch = (at: number[], updates: number) => {
    const ask = { left: updates }
    asked.push([at, updates])
    spent.push(ask)
    return ask
  }
  const rt = {
    context: {},
    setup: { viewport: [1, 1] },
    layout: { selectionRoots: roots },
    services: { residency: { prefetch } },
    run: {
      selectionUniforms: { pixelScale: [1, 1], cameraWorld: [0, 0, 0] },
      gate: { cam: { planesRelative: AHEAD } },
      gpuSelection: { world: { heldPlacements } },
    },
  }
  const image = () => warmHeldFiles(rt as never)
  image()
  assert.deepEqual(
    asked,
    [[[102, 101], 5]],
    'the near one at its nearest, the coarser first; none behind; the wide one past the budget',
  )
  image()
  assert.deepEqual(
    asked[1],
    [Array.from({ length: PREFETCH_BUNDLES }, (_, k) => 201 + k), 5],
    'the near one still asking: the wide one, alone in the next image',
  )
  image()
  assert.equal(asked.length, 2, 'both still asking: nothing asked')
  spent[0].left = 0
  image()
  assert.deepEqual(asked[2], [[102, 101], 5], 'asked again once its ask is spent')
  spent[2].left = 0
  held = false
  image()
  assert.equal(asked.length, 3, 'held no more: nothing asked')
})
