// The frames a ghost run captures along a segment: windows of ten frames — the one before a
// disocclusion, its own and the eight after —, one frame every so many, a run's override over the
// plans of the moving segments, a still view each of its frames; the depth a window's mask reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkPlan,
  depthShots,
  plannedShots,
  readEvery,
  readWindows,
  shotFrames,
  strided,
  windowFrames,
  withPlans,
} from './shots.ts'
import { readStride } from './ghostOptions.ts'

test("a play at several display intervals a frame captures the plan's instants that fall on its frames (#1598)", () => {
  assert.deepEqual(strided([9, 10, 11, 12, 15, 30], 3), [9, 12, 15, 30])
  assert.deepEqual(strided([9, 10], 1), [9, 10])
  assert.equal(strided(null, 3), null)
  assert.throws(() => strided([10, 11], 3), /^Error: BENCH_GHOST_STEP: none of the frames 10, 11/)
  assert.equal(readStride(undefined, 'aa'), 1)
  assert.equal(readStride('25', 'aa'), 3)
  assert.equal(readStride('16.67', 'judged'), 2)
  assert.throws(
    () => readStride('20', 'aa'),
    /^Error: BENCH_GHOST_STEP: --step-ms 20: a whole number/,
  )
  assert.throws(() => readStride('25', 'reference'), /references are drawn at the display's step/)
})

test('a window starting at k is frames k − 1 to k + 8', () => {
  assert.deepEqual(windowFrames(30), [29, 30, 31, 32, 33, 34, 35, 36, 37, 38])
})

test('a plan captures its windows and one frame every so many, in order, each once', () => {
  assert.deepEqual(
    plannedShots({ windows: [12], every: 10 }, 40),
    [0, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 30],
  )
  assert.deepEqual(plannedShots({ every: 1 }, 4), [0, 1, 2, 3], 'a still view: every frame')
  assert.deepEqual(
    plannedShots({ windows: [1, 5] }, 20),
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
    'two windows overlapping',
  )
})

test('a window’s mask reads the reference’s depth at its first frame and the one before', () => {
  assert.deepEqual([...depthShots({ windows: [12, 100], every: 10 })], [11, 12, 99, 100])
  assert.equal(depthShots({ every: 10 }).size, 0)
})

test('a plan the segment cannot play is refused by name', () => {
  const refused = (plan: object, frames: number, why: RegExp) =>
    assert.throws(() => checkPlan('walk', plan, frames), {
      message: new RegExp(`^BENCH_GHOST_SHOTS: ${why.source}`),
    })
  assert.doesNotThrow(() => checkPlan('walk', { windows: [1, 31] }, 40))
  refused({ windows: [0] }, 40, /walk: the window at 0 needs frames -1 to 8 of its 40/)
  refused({ windows: [32] }, 40, /walk: the window at 32 needs frames 31 to 40/)
  refused({ windows: [2.5] }, 40, /walk: the window at 2.5/)
  refused({ every: 0 }, 40, /walk: one frame every 0/)
  refused({}, 40, /walk: a plan of no window and no step/)
})

test('a run’s override takes the place of the moving segments’ plans; a still view keeps its own', () => {
  const segments = [
    { name: 'start', frames: 8, stand: true, shots: { every: 1 } },
    { name: 'walk', frames: 400, shots: { windows: [20], every: 50 } },
    { name: 'way in', frames: 60 },
  ]
  const [start, walk, way] = withPlans(segments, { every: 90 })
  assert.deepEqual(start.shots, { every: 1 })
  assert.deepEqual(walk.shots, { windows: [20], every: 90 }, 'the windows kept, the step given')
  assert.equal(way.shots, undefined)
  assert.deepEqual(withPlans(segments, { windows: [100, 300] })[1].shots, {
    windows: [100, 300],
    every: 50,
  })
  assert.throws(() => withPlans(segments, { windows: [395] }), /the window at 395/)
  assert.throws(() => withPlans([segments[0]], { every: 5 }), /declares no shots to override/)
})

test('a segment captures its path’s shots, its plan in a ghost run alone, else its last frame', () => {
  const plan = { frames: 30, shots: { every: 10 } }
  assert.deepEqual(shotFrames(plan, true), [0, 10, 20])
  assert.equal(shotFrames(plan, false), null)
  assert.deepEqual(shotFrames({ frames: 9, track: { shots: [4, 1, 4] } }, false), [4, 1])
})

test('the run’s windows and step read as whole numbers, refused by name otherwise', () => {
  assert.deepEqual(readWindows('120,900'), [120, 900])
  assert.equal(readWindows(undefined), undefined)
  assert.equal(readEvery('90'), 90)
  assert.throws(() => readWindows('12,a'), /^Error: BENCH_GHOST_SHOTS: --ghost-windows 12,a/)
  assert.throws(() => readWindows(''), /--ghost-windows/)
  assert.throws(() => readEvery('1.5'), /^Error: BENCH_GHOST_SHOTS: --ghost-every 1.5/)
})
