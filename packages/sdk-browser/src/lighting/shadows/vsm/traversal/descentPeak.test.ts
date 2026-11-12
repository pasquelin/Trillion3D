import test from 'node:test'
import assert from 'node:assert/strict'
import { createListFeedback, type ListPeaks } from '../../../../geometry/dag/lists/listFeedback.ts'
import { followPeak } from './requests.ts'

const CAPS = { nodes: 1000, candidates: 1 << 20, visible: 1 << 20 }

/** Following a descent's rises one after the other: the pages drawn again and the overflows said, in order. */
function follow(...rises: ({ from: number; to: number } | undefined)[]) {
  const done: string[] = []
  const feedback = createListFeedback(({ peak, cap }) => done.push(`say ${peak}/${cap}`))
  for (const risen of rises) followPeak(risen, CAPS, () => done.push('redraw'), feedback)
  return done
}

test('a mark that rose past what the last rise holds has the pages drawn again, the budget holding it now', () => {
  assert.deepEqual(follow(undefined), [])
  assert.deepEqual(follow({ from: 0, to: 300 }), ['redraw'])
  // Images drawn before the budget rose land a mark it holds: they were drawn again with it.
  assert.deepEqual(follow({ from: 300, to: 600 }), [])
  assert.deepEqual(follow({ from: 300, to: 601 }), ['redraw'])
})

test('a mark past the cap is said once a mark, its pages drawn again only while the budget could still grow', () => {
  assert.deepEqual(follow({ from: 400, to: 1000 }), ['redraw'])
  assert.deepEqual(follow({ from: 400, to: 1200 }, { from: 1200, to: 1300 }), [
    'redraw',
    'say 1200/1000',
    'say 1300/1000',
  ])
  assert.deepEqual(follow({ from: 500, to: 1500 }), ['say 1500/1000'])
})

test('the peaks a rise hands the feedback are one record, its nodes written at each rise', () => {
  const seen: ListPeaks[] = [],
    read: number[][] = []
  const feedback = (peaks: ListPeaks) => {
    seen.push(peaks)
    read.push([peaks.nodes, peaks.candidates, peaks.visible])
  }
  for (const to of [300, 700, 1500]) followPeak({ from: 0, to }, CAPS, () => {}, feedback)
  assert.deepEqual(
    seen.map((peaks) => peaks === seen[0]),
    [true, true, true],
    'one record over three rises',
  )
  assert.deepEqual(read, [
    [300, 0, 0],
    [700, 0, 0],
    [1500, 0, 0],
  ])
})
