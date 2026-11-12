import test from 'node:test'
import assert from 'node:assert/strict'
import { createListFeedback, type ListOverflow } from './listFeedback.ts'

const CAPS = { nodes: 100, candidates: 200, visible: 300 }

test('a readback noted lists none of the lists again: they are listed once, not at each frame', (t) => {
  const said: ListOverflow[] = []
  const feedback = createListFeedback((overflow) => said.push(overflow))
  const keys = t.mock.method(Object, 'keys')
  // Three frames: one under every cap, one past two caps, one past them again lower.
  feedback({ nodes: 10, candidates: 20, visible: 30 }, CAPS)
  feedback({ nodes: 150, candidates: 20, visible: 400 }, CAPS)
  feedback({ nodes: 120, candidates: 20, visible: 350 }, CAPS)
  const listed = keys.mock.callCount()
  keys.mock.restore()
  assert.equal(listed, 0)
  // Said in the lists' order, once a mark.
  assert.deepEqual(
    said.map(({ list, peak, highWater }) => [list, peak, highWater]),
    [
      ['nodes', 150, 150],
      ['visible', 400, 400],
    ],
  )
})
