// A shadow page drawn from a cluster whose finer group was missing is drawn again once that group
// comes in, once, and no other page is (#1728): the ground's coarse clusters, higher than the ground then
// shown, left dark patches on it for good. The shipped steps run over a pool of four pages
// (`finerArrival.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { ground } from './finerArrival.fixture.ts'

const MIDS = ['root', 'mid-left', 'mid-right'],
  LEFT = [...MIDS, 'leaf0', 'leaf1'],
  EVERY = [...LEFT, 'leaf2', 'leaf3']
const FINEST = [['leaf0'], ['leaf1'], ['leaf2'], ['leaf3']]

test('the pages drawn from a coarse level are drawn again as the finer one lands, and show it', () => {
  const g = ground()
  assert.deepEqual(g.frame({ resident: ['root'] }), [0, 1, 2, 3], 'the first image')
  assert.deepEqual(g.holds, [['root'], ['root'], ['root'], ['root']])
  assert.deepEqual(g.frame({ resident: EVERY }), [0, 1, 2, 3], 'each page once')
  assert.deepEqual(g.holds, FINEST, 'what a forced redraw would hold')
  for (let k = 0; k < 5; k++) assert.deepEqual(g.frame(), [], 'the load over, nothing is drawn')
})

test('an arrival draws again the pages it touches alone, once; a wait draws none', () => {
  const g = ground()
  g.frame({ resident: MIDS })
  for (let k = 0; k < 3; k++) assert.deepEqual(g.frame(), [], 'waiting draws nothing')
  assert.deepEqual(g.frame({ resident: LEFT }), [0, 1], 'the left side alone')
  assert.deepEqual(g.frame(), [], 'once')
  assert.deepEqual(g.frame({ resident: EVERY }), [2, 3])
  assert.deepEqual(g.frame(), [])
  assert.deepEqual(g.holds, FINEST)
})

test('a level the maps do not ask draws nothing again', () => {
  const g = ground()
  g.frame({ resident: MIDS, threshold: 0.1 })
  assert.deepEqual(g.holds[0], ['mid-left'], 'within the maps’ threshold')
  assert.deepEqual(g.frame({ resident: EVERY }), [])
  assert.deepEqual(g.frame(), [])
})

test('a page nobody asks as the level lands is drawn from it when it is asked again', () => {
  const g = ground()
  g.frame({ resident: MIDS })
  assert.deepEqual(g.frame({ resident: EVERY, asked: [0, 1] }), [0, 1])
  assert.deepEqual(g.frame(), [2, 3])
  assert.deepEqual(g.holds, FINEST)
})

test('over the budget of a frame the pages wait for the next ones, each drawn once', () => {
  const g = ground()
  g.frame({ resident: MIDS })
  const frames = [
    g.frame({ resident: EVERY, budget: 3 }),
    g.frame({ budget: 3 }),
    g.frame({ budget: 3 }),
  ]
  assert.deepEqual(frames, [[0, 1, 2], [3], []])
  assert.deepEqual(g.holds, FINEST)
})

test('a coarse page that keeps its dynamic layer is cured too; a distant light’s one page is left to its turn', () => {
  const coarse = ground()
  const map = { coarseDynamicCached: true }
  coarse.frame({ resident: MIDS, map })
  assert.deepEqual(coarse.frame({ resident: EVERY, map }), [0, 1, 2, 3])
  const distant = ground()
  distant.frame({ resident: MIDS, map: { distant: true } })
  assert.deepEqual(distant.frame({ resident: EVERY, map: { distant: true } }), [])
})

// The object is cached as dynamic: the stale of a mover's box leaves a map over a receiver cover, whose
// dynamic layer is drawn each frame, and the coarse pages that keep theirs; the arrival must not (#1728).
test('the pages of a moving object are cured as a still one’s, over a receiver cover and coarse', () => {
  for (const map of [{ useCover: true }, { useCover: true, coarseDynamicCached: true }])
    for (const coarse of [false, true]) {
      const g = ground({ moving: true })
      g.frame({ resident: MIDS, map, coarse })
      assert.deepEqual(g.frame({ resident: LEFT, map, coarse }), [0, 1])
      assert.deepEqual(g.frame({ map, coarse }), [], 'once')
      assert.deepEqual(g.frame({ resident: EVERY, map, coarse }), [2, 3])
      assert.deepEqual(g.holds, FINEST)
    }
})

test('a finer shape that reaches into a page its coarser one never touched is drawn there, and no further', () => {
  const g = ground({ reaching: true })
  g.frame({ resident: LEFT.concat('leaf2', 'leaf3').filter((url) => !/leaf[01]/.test(url)) })
  assert.deepEqual(g.holds[2], ['leaf2'], 'a page that waits for nothing')
  assert.deepEqual(g.frame({ resident: EVERY }), [0, 1, 2], 'page 3 keeps its cache')
  assert.deepEqual(g.holds[2], ['leaf1', 'leaf2'])
  assert.deepEqual(g.frame(), [], 'once')
  const loose = ground({ reaching: true })
  loose.frame({ resident: MIDS, threshold: 0.1 })
  assert.deepEqual(
    loose.frame({ resident: EVERY }),
    [],
    'no page of a map that asks no finer shape',
  )
})

test('a page drawn again whole for another change takes none of the budget', () => {
  const g = ground()
  g.frame({ resident: MIDS })
  g.changed([-2, 0, 0], [-1.6, 0, 0])
  assert.deepEqual(
    g.frame({ resident: EVERY, budget: 1 }),
    [0, 1],
    'page 0 changed, page 1 the budget',
  )
  assert.deepEqual(g.frame({ budget: 1 }), [2])
  // Asked coarse from fine, every page is drawn again whole.
  const asked = ground()
  asked.frame({ resident: MIDS })
  assert.deepEqual(asked.frame({ resident: EVERY, budget: 1, coarse: true }), [0, 1, 2, 3])
  assert.deepEqual(asked.frame({ budget: 1, coarse: true }), [])
})
