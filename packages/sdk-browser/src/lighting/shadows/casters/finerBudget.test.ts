// What a frame reads and tells of the finer groups that came in (`finerBoxes.ts`, `finerZones.ts`): a
// forest that grows, shares that wait for one another, and the boxes a frame has room for.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SHADOWLESS_ROOT } from '../../../visibility/shader/castingMark.ts'
import { VISITS } from './finerZones.ts'
import { forest } from './finerForest.fixture.ts'

const MIDS = ['root', 'mid-left', 'mid-right']
const LEAVES = ['leaf0', 'leaf1', 'leaf2', 'leaf3']

test('a forest that grows by more trees than a frame reads has those read alone, spread', () => {
  const { land, read, append } = forest(8000, { held: 5000 })
  land('root')
  land(...MIDS)
  append()
  assert.ok(land(...MIDS, 'leaf0', 'leaf1').length > 0)
  assert.deepEqual([read.visits, read.most, read.frames], [3000, VISITS, 3])
  land(...MIDS, ...LEAVES)
  assert.equal(read.visits, 0)
})

test('trees that join during a reading are read after it, each tree once', () => {
  const { land, read, append, onFrame } = forest(8000, { held: 5000 })
  land('root')
  onFrame(() => {
    if (read.frames !== 2) return
    const { visits } = read
    append()
    // The packing asks their marks too.
    read.visits = visits
  })
  land(...MIDS)
  assert.equal(read.visits, 8000)
})

test('a share with no room left waits for the next frame, its clusters apart', () => {
  const { land, frame, finer } = forest(3 * 700, { models: 3 })
  land('root')
  land(...MIDS)
  finer.settled()
  for (let k = 0; k < 9; k++) frame([...MIDS, ...LEAVES])
  assert.deepEqual([finer.count(), finer.owed], [2 * 2 * 700, true])
  finer.settled()
  frame([...MIDS, ...LEAVES])
  assert.deepEqual([finer.count(), finer.owed], [2 * 700, false])
})

test('the placements that cast nothing take no room: the others keep their clusters apart', () => {
  const { placed, land } = forest(1000)
  // Each finer shape reaches out: with the two coarser clusters, six boxes a placement.
  for (let leaf = 0; leaf < 4; leaf++) placed[0].pages[leaf].max[1] = 0.7
  for (let w = 100; w < 1000; w++) Object.assign(placed[w], { mark: SHADOWLESS_ROOT })
  land('root')
  land(...MIDS)
  assert.equal(land(...MIDS, ...LEAVES).length, 6 * 100)
})

test('a share whose changes wait for another’s reads what the frame leaves, never all its trees', () => {
  const trees = 2000,
    moving = 600
  const { placed, land, read, move, onFrame } = forest(2 * trees, { models: 2 })
  land('root')
  land(...MIDS)
  onFrame(() => {
    for (let k = 0; k < moving; k++)
      for (const model of [0, 1]) {
        const w = 2 * (read.frames * moving + k) + model
        move(w, placed[w].world.elements[12] + 1)
      }
  })
  assert.ok(land(...MIDS, ...LEAVES).length > 0)
  assert.deepEqual([read.visits, read.frames], [3 * moving, 2])
})
