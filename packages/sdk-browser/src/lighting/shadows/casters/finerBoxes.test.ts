// The boxes of the clusters whose finer group came in (`finerBoxes.ts`), over the test DAG placed as a
// forest: the coarser cluster's where few are, its placement's or a zone's where they are many — never
// the world's —, and the pages of a ground under them, sixteen metres a side.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dagFixture } from '../../../geometry/selection/dag.fixture.ts'
import { packed } from '../../../geometry/dag/selection/selectionHelpers.fixture.ts'
import { packDagSelection } from '../../../geometry/dag/pack/pack.ts'
import { createDagResidencyUpload } from '../../../geometry/dag/residencyUpload.ts'
import { pageResidency } from '../../../geometry/dag/readiness.fixture.ts'
import { FINER_PAGES } from '../../../geometry/dag/finerPages.ts'
import { dagPageUrls } from '../../../geometry/dag/pack/pack.fixture.ts'
import { createFinerBoxes, shadowsFollowFiner } from './finerBoxes.ts'
import type { FollowRuntime } from './followChanges.ts'

const PAGE = 16
/** Metres between two trees of a copse. */
const APART = 8

/** Two square copses of `trees` trees in all, `GAP` metres of meadow between them. */
const GAP = 4096
function forest(trees: number) {
  const { roots } = packed(dagFixture())
  const side = Math.ceil(Math.sqrt(trees / 2))
  const placed = Array.from({ length: trees }, (_, k) => {
    const world = { elements: Array.from(roots[0].world.elements) },
      east = k % 2,
      at = k >> 1
    world.elements[12] = (at % side) * APART + east * (side * APART + GAP)
    world.elements[14] = Math.floor(at / side) * APART
    const localBox = Float64Array.of(-2, -0.5, 0, 2, 0.5, 0)
    return { ...roots[0], world, localBox, worldBox: new Float64Array(6), boxAt: undefined }
  })
  const dag = packDagSelection(placed)
  const upload = createDagResidencyUpload({ packed: dag, cold: () => {} })
  const names = dagPageUrls(dag)
  const finer = createFinerBoxes()
  const rt = {
    lights: { store: { count: 1 }, mobility: { cachedDynamic: () => false }, finer },
    layout: {
      selectionRoots: placed,
      placement: dag.pageIndex,
      recordOf: (page: number) => roots[0].pages[page % roots[0].pages.length],
    },
    run: { gpuSelection: { finer: upload.finer } },
  } as unknown as FollowRuntime
  const land = (...urls: string[]) => {
    finer.settled()
    upload(pageResidency(Uint32Array.from(names, (url) => (urls.includes(url) ? 1 : 0))))
    shadowsFollowFiner(rt, 0.001)
    return Array.from({ length: finer.count() }, (_, k) => {
      const { min, max, ...facts } = finer.read(k)
      return { ...facts, min: [...min], max: [...max] }
    })
  }
  return { placed, land }
}
type Boxes = ReturnType<ReturnType<typeof forest>['land']>

/** The ground's pages under boxes. */
function pagesOf(boxes: Pick<Boxes[number], 'min' | 'max'>[]) {
  const pages = new Set<string>()
  for (const { min, max } of boxes)
    for (let x = Math.floor(min[0] / PAGE); x <= Math.floor(max[0] / PAGE); x++)
      for (let z = Math.floor(min[2] / PAGE); z <= Math.floor(max[2] / PAGE); z++)
        pages.add(`${x},${z}`)
  return pages
}
const MIDS = ['root', 'mid-left', 'mid-right']

test('a few placements are boxed cluster by cluster', () => {
  const { land } = forest(8)
  land('root')
  const boxes = land(...MIDS)
  assert.equal(boxes.length, 8)
  assert.equal(land(...MIDS, 'leaf0', 'leaf1').length, 8, 'the left side alone')
  for (const { error, reach, radius } of boxes) {
    assert.ok(Math.abs(error - 0.2 / 0.001) < 0.1, `an error of ${error} times the tolerance`)
    assert.equal(reach, false)
    assert.ok(radius >= 2.3, 'the ball the error is judged in')
  }
})

test('a parked placement declares none', () => {
  const { placed, land } = forest(8)
  Object.assign(placed[3], { parked: true })
  land('root')
  assert.equal(land(...MIDS).length, 7)
})

test('a forest past the most boxed apart is boxed by zones: the pages of its trees, never the meadow', () => {
  for (const trees of [FINER_PAGES, FINER_PAGES + 1, 20000]) {
    const { placed, land } = forest(trees)
    land('root')
    const boxes = land(...MIDS)
    assert.ok(boxes.length > 1 && boxes.length <= FINER_PAGES, `${boxes.length} boxes`)
    for (const { min, max } of boxes) assert.ok(max[0] - min[0] < GAP, 'no box across the meadow')
    const told = pagesOf(boxes),
      under = pagesOf(
        placed.map(({ world: { elements: e } }) => ({
          min: [e[12] - 2, 0, e[14]],
          max: [e[12] + 2, 0, e[14]],
        })),
      )
    for (const page of under) assert.ok(told.has(page), `page ${page} under a tree`)
    assert.ok(
      told.size <= under.size * 1.5,
      `${told.size} pages told for ${under.size} under a tree`,
    )
    assert.equal(land(...MIDS).length, 0, 'once')
  }
})

test('a box past the grid of the zones widens them, and one that is not finite ends the search', () => {
  const list = createFinerBoxes(8)
  const facts = { error: 1, radius: 1, moving: true, reach: false, byZone: true }
  const at = (x: number) => list.enter(Float64Array.of(x, 0, 0, x + 1, 1, 1), facts)
  for (const x of [0, 1e6, 1e6 + 1, Infinity]) at(x)
  assert.equal(list.count(), 3)
  assert.deepEqual([list.read(0).max[0], list.read(1).min[0]], [1, 1e6], 'the far ones apart')
})
