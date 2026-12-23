// The boxes of the clusters whose finer group came in (`finerBoxes.ts`), over the test DAG placed as a
// forest: the coarser cluster's where few are, its placement's or a zone's where they are many — never
// the world's —, and the pages of a ground under them, sixteen metres a side.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dagFixture } from '../../../geometry/selection/dag.fixture.ts'
import { packed } from '../../../geometry/dag/selection/selectionHelpers.fixture.ts'
import { packDagSelection } from '../../../geometry/dag/pack/pack.ts'
import { appendDagRoots } from '../../../geometry/dag/pack/packAppend.ts'
import { dagRootCounts } from '../../../geometry/dag/pack/packCapacity.ts'
import { createDagResidencyUpload } from '../../../geometry/dag/residencyUpload.ts'
import { pageResidency } from '../../../geometry/dag/readiness.fixture.ts'
import { FINER_PAGES } from '../../../geometry/dag/finerPages.ts'
import { dagPageUrls } from '../../../geometry/dag/pack/pack.fixture.ts'
import { rootWritten } from '../../../geometry/selection/rootsRevision.ts'
import { worldMoved } from '../../../geometry/selection/rootWorld.ts'
import { createFinerBoxes, shadowsFollowFiner } from './finerBoxes.ts'
import { ZONES } from './finerZones.ts'

import type { FollowRuntime } from './followChanges.ts'

/** The placements a frame may read. */
const VISITS = 1024
const PAGE = 16
/** Metres between two trees of a copse. */
const APART = 8

/** Metres of meadow between the two copses. */
const GAP = 4096
/** Two square copses of `trees` trees in all, of `models` models in turn, the first `held` of them packed:
 *  `append` has the others join. */
function forest(trees: number, { held = trees, models = 1 } = {}) {
  const made = Array.from({ length: models }, () => packed(dagFixture()).roots[0])
  const roots = [made[0]]
  const side = Math.ceil(Math.sqrt(trees / 2))
  const placed = Array.from({ length: trees }, (_, k) => {
    const world = { elements: Array.from(roots[0].world.elements) },
      east = k % 2,
      at = k >> 1
    world.elements[12] = (at % side) * APART + east * (side * APART + GAP)
    world.elements[14] = Math.floor(at / side) * APART
    const localBox = Float64Array.of(-2, -0.5, 0, 2, 0.5, 0)
    return { ...made[k % models], world, localBox, worldBox: new Float64Array(6), boxAt: undefined }
  })
  const dag = packDagSelection(placed.slice(0, held), { ...dagRootCounts(placed), ahead: true })
  const upload = createDagResidencyUpload({ packed: dag, cold: () => {} })
  const names = dagPageUrls(dag)
  const finer = createFinerBoxes()
  // Each placement a frame reads is asked once whether it moves.
  let everyFrame = () => {}
  const onFrame = (each: () => void) => (everyFrame = each)
  const read = { visits: 0, most: 0, frames: 0 }
  const asked = () => {
    read.visits++
    return false
  }
  const rt = {
    lights: { store: { count: 1 }, mobility: { cachedDynamic: asked, moves: asked }, finer },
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
    Object.assign(read, { visits: 0, most: 0, frames: 0 })
    do {
      const before = read.visits
      everyFrame()
      shadowsFollowFiner(rt, 0.001)
      read.frames++
      read.most = Math.max(read.most, read.visits - before)
    } while (finer.owed)
    return Array.from({ length: finer.count() }, (_, k) => {
      const { min, max, ...facts } = finer.read(k)
      return { ...facts, min: [...min], max: [...max] }
    })
  }
  /** Tree `w` stands at `x`. */
  const move = (w: number, x: number) => {
    placed[w].world.elements[12] = x
    worldMoved(placed[w], w)
  }
  /** The boxes declared since, consumed. */
  const told = () => {
    const boxes = finer.count()
    finer.settled()
    return boxes
  }
  const append = () => {
    assert.ok(appendDagRoots(dag, placed.slice(held)))
    upload.append()
  }
  return { placed, land, read, move, append, onFrame, told, pages: upload.finer }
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

/** The pages under the trees that stand. */
const underTrees = (placed: ReturnType<typeof forest>['placed']) =>
  pagesOf(
    placed
      .filter((root) => !(root as { parked?: boolean }).parked)
      .map(({ world: { elements: e } }) => ({
        min: [e[12] - 2, 0, e[14]],
        max: [e[12] + 2, 0, e[14]],
      })),
  )

/** Every page under a tree is told, and at most half as many more. */
function assertTold(boxes: Boxes, placed: ReturnType<typeof forest>['placed']) {
  const told = pagesOf(boxes),
    under = underTrees(placed)
  for (const page of under) assert.ok(told.has(page), `page ${page} under a tree`)
  assert.ok(told.size <= under.size * 1.5, `${told.size} pages told for ${under.size} under a tree`)
}

test('a forest is told by zones: the pages of its trees, never the meadow', () => {
  for (const trees of [ZONES + 1, FINER_PAGES + 1, 20000]) {
    const { placed, land } = forest(trees)
    land('root')
    const boxes = land(...MIDS)
    assert.ok(boxes.length > 1 && boxes.length <= ZONES, `${boxes.length} boxes`)
    for (const { min, max } of boxes) assert.ok(max[0] - min[0] < GAP, 'no box across the meadow')
    assertTold(boxes, placed)
    assert.equal(land(...MIDS).length, 0, 'once')
  }
})

test('an arrival on a forest reads no placement once its zones are made, and their making is spread', () => {
  const trees = 100_000
  const { placed, land, read } = forest(trees)
  land('root')
  land(...MIDS)
  assert.equal(read.visits, trees, 'each placement read once')
  assert.ok(read.most <= VISITS, `${read.most} placements read in a frame`)
  const boxes = land(...MIDS, 'leaf0', 'leaf1')
  assert.deepEqual([read.visits, read.frames], [0, 1])
  assertTold(boxes, placed)
  assert.equal(land(...MIDS, 'leaf0', 'leaf1').length, 0)
  assert.deepEqual([read.visits, read.frames], [0, 1], 'nothing came in: nothing is read')
})

test('the placements that moved, came back or left are read, they alone', () => {
  const { placed, land, read, move } = forest(FINER_PAGES + 1)
  // A tree stands parked while the zones are made.
  Object.assign(placed[7], { parked: true })
  move(7, -500)
  land('root')
  land(...MIDS)
  move(3, -900)
  Object.assign(placed[7], { parked: false })
  rootWritten(7)
  // Another session's root, past this one's.
  rootWritten(1e6)
  const boxes = land(...MIDS, 'leaf0', 'leaf1')
  assert.equal(read.visits, 2)
  assertTold(boxes, placed)
})

test('the placements that join are read, they alone', () => {
  const { placed, land, read, append } = forest(FINER_PAGES + 10, { held: FINER_PAGES })
  land('root')
  land(...MIDS)
  append()
  const boxes = land(...MIDS, 'leaf0', 'leaf1')
  assert.equal(read.visits, 10)
  assertTold(boxes, placed)
})

test('several forests never fill a frame past its boxes: the last ones wait for the next', () => {
  const { land, read, onFrame, told } = forest(16 * (ZONES + 1), { models: 16 })
  let most = 0
  // Each frame's plan consumes the boxes the one before declared.
  onFrame(() => (most = Math.max(most, told())))
  land('root')
  land(...MIDS)
  land(...MIDS, 'leaf0', 'leaf1')
  assert.equal(read.visits, 0)
  assert.ok(read.frames > 1, 'more zones than a frame holds')
  assert.ok(most > 0 && most <= FINER_PAGES, `${most} boxes in a frame`)
})

test('placements changed unnamed, or too many, are all read again, spread', () => {
  const trees = 5000
  const { placed, land, read, move } = forest(trees)
  land('root')
  land(...MIDS)
  for (let w = 0; w < trees; w++) move(w, placed[w].world.elements[12] + 3000)
  const boxes = land(...MIDS, 'leaf0', 'leaf1')
  assert.deepEqual([read.visits, read.most], [trees, VISITS])
  assertTold(boxes, placed)
  rootWritten()
  land(...MIDS, 'leaf0', 'leaf1', 'leaf2', 'leaf3')
  assert.equal(read.visits, trees)
})

test('a placement that never rests holds back no arrival for good', () => {
  const { land, read, onFrame } = forest(5000)
  land('root')
  onFrame(() => rootWritten())
  assert.ok(land(...MIDS).length > 0)
  assert.equal(read.visits, 2 * 5000, 'two readings at most')
})

test('the zones kept are bounded, and go with their model', () => {
  const { placed, land, pages } = forest(100_000)
  const bare = pages.hostBytes
  land('root')
  assert.equal(pages.zones?.hostBytes ?? 0, 0, 'nothing kept before an arrival needs it')
  land(...MIDS)
  const kept = pages.zones!.hostBytes
  assert.ok(kept > 0 && kept <= 80 * ZONES, `${kept} bytes`)
  assert.ok(pages.hostBytes >= bare + kept, 'counted with the cut')
  // The model leaves the scene: its next arrival keeps nothing.
  for (const root of placed) Object.assign(root, { parked: true })
  rootWritten()
  assert.equal(land(...MIDS, 'leaf0', 'leaf1').length, 0)
  assert.equal(pages.zones!.hostBytes, 0)
})
