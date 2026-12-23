// The boxes of the clusters whose finer group came in (`finerBoxes.ts`), over the test DAG placed as a
// forest: the coarser cluster's where few are, its placement's or a zone's where they are many — never
// the world's —, and the pages of a ground under them, sixteen metres a side.
import test from 'node:test'
import assert from 'node:assert/strict'
import { FINER_PAGES } from '../../../geometry/dag/finerPages.ts'
import { rootWritten } from '../../../geometry/selection/rootsRevision.ts'
import { SHADOWLESS_ROOT } from '../../../visibility/shader/castingMark.ts'
import { VISITS, ZONES } from './finerZones.ts'
import { forest, pagesOf, type Boxes, GAP } from './finerForest.fixture.ts'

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
  const { placed, land, read, pages } = forest(100_000)
  const bare = pages.hostBytes
  land('root')
  assert.equal(pages.zones?.hostBytes ?? 0, 0, 'nothing kept before an arrival needs it')
  land(...MIDS)
  const kept = pages.zones!.hostBytes
  assert.ok(kept > 0 && kept <= 210 * ZONES, `${kept} bytes`)
  assert.ok(pages.hostBytes >= bare + kept, 'counted with the cut')
  // The model leaves the scene: its next arrival keeps nothing, and the ones after read nothing.
  for (const root of placed) Object.assign(root, { parked: true })
  rootWritten()
  assert.equal(land(...MIDS, 'leaf0', 'leaf1').length, 0)
  assert.equal(pages.zones!.hostBytes, 0)
  assert.equal(land(...MIDS, 'leaf0', 'leaf1', 'leaf2', 'leaf3').length, 0)
  assert.equal(read.frames, 1, 'a hidden model is not read again at each arrival')
})

test('what else moves has no placement of the forest read again', () => {
  const { placed, land, read, move } = forest(5000)
  land('root')
  land(...MIDS)
  // An object of another model that moved on 3000 frames, then a tree that did.
  for (let k = 0; k < 3000; k++) rootWritten(1e6)
  for (let k = 0; k < 3000; k++) move(3, -900 - k)
  const boxes = land(...MIDS, 'leaf0', 'leaf1')
  assert.deepEqual([read.visits, read.frames], [1, 1])
  assertTold(boxes, placed)
})

test('trees that move on every frame hold back no arrival', () => {
  const trees = 5000
  const { placed, land, read, move, onFrame } = forest(trees)
  land('root')
  onFrame(() => {
    for (let w = 0; w < VISITS; w++) move(w, placed[w].world.elements[12] + 1)
  })
  const boxes = land(...MIDS)
  assert.equal(read.frames, Math.ceil(trees / VISITS))
  assertTold(boxes, placed)
})

test('many small models that come in at once are read a few a frame, each told once', () => {
  const trees = 60 * 100
  const { land, read, onFrame, told } = forest(trees, { models: 60 })
  land('root')
  let boxes = 0
  onFrame(() => (boxes += told()))
  const last = land(...MIDS).length
  boxes += last
  assert.ok(read.most <= VISITS, `${read.most} placements read in a frame`)
  assert.deepEqual([read.visits, boxes], [trees, trees])
})

test('a list no plan consumed joins nothing: what finds no room waits', () => {
  const { land, frame, finer } = forest(5 * 1000, { models: 5 })
  land('root')
  frame(MIDS)
  for (let k = 0; k < 9; k++) frame(MIDS)
  assert.deepEqual([finer.count(), finer.owed], [4000, true])
  for (let k = 0; k < finer.count(); k++) assert.ok(finer.read(k).max[0] - finer.read(k).min[0] < 5)
  finer.settled()
  frame(MIDS)
  assert.deepEqual([finer.count(), finer.owed], [1000, false])
})

test('the boxes that reach out are the finer shapes’ alone, of a few trees or of a forest', () => {
  for (const trees of [8, FINER_PAGES + 1]) {
    const { land, move } = forest(trees, { reaching: true })
    // One tree stands alone, in a zone of its own.
    move(0, -5000)
    land('root', 'mid-left', 'mid-right')
    const boxes = land(...MIDS, 'leaf0', 'leaf1').filter(({ min }) => min[0] < -4000)
    const spans = boxes.map(({ min, max, reach }) => [reach, min[0] + 5000, max[0] + 5000])
    assert.deepEqual(
      spans.map((span) => span.map((v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v))),
      [
        [false, -2, 0],
        [true, -1, 0.6],
      ],
      `of ${trees} trees`,
    )
  }
})

test('a model that casts no shadow declares none, and one of no casting surface is not read', () => {
  const trees = FINER_PAGES + 1
  const shadowless = forest(trees)
  for (const root of shadowless.placed) Object.assign(root, { mark: SHADOWLESS_ROOT })
  shadowless.land('root')
  assert.equal(shadowless.land(...MIDS).length, 0)
  shadowless.land(...MIDS, 'leaf0', 'leaf1')
  assert.deepEqual([shadowless.read.visits, shadowless.read.frames], [0, 1])
  // One tree of it casts again: it is told, alone.
  Object.assign(shadowless.placed[5], { mark: 0 })
  rootWritten(5)
  assert.equal(shadowless.land(...MIDS, 'leaf0', 'leaf1', 'leaf2', 'leaf3').length, 1)
  const leaves = forest(trees, { surface: { transparent: true } })
  leaves.land('root')
  assert.equal(leaves.land(...MIDS).length, 0)
  assert.deepEqual([leaves.read.visits, leaves.read.frames], [0, 1])
})
