// A history's stamp (`stampFor`) is its target's once the encoder that wrote it is submitted, never
// where it is dropped; each encoder's its own, whatever order they are submitted in; an array copied
// into the target's own, never shared with the record the encoder fills again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { stampFor, stampOnSubmit } from './stampOnSubmit.ts'
import { commitSubmitted, dropSubmitted } from './frameRetire.ts'

const encoder = () => ({}) as GPUCommandEncoder

test('a stamp lands at its encoder’s submit alone, each encoder’s its own', () => {
  const history = { seen: -1, turn: 0, size: [0, 0] }
  const dropped = encoder()
  stampOnSubmit(dropped, history, { seen: 4, turn: 1 })
  dropSubmitted(dropped)
  assert.deepEqual([history.seen, history.turn], [-1, 0], 'dropped: nothing')
  const first = encoder(),
    second = encoder()
  stampOnSubmit(first, history, { seen: 4, turn: 1 })
  stampOnSubmit(second, history, { seen: 5, turn: 0 })
  commitSubmitted(first)
  assert.deepEqual([history.seen, history.turn], [4, 1], 'the first encoder’s')
  commitSubmitted(second)
  assert.deepEqual([history.seen, history.turn], [5, 0])
  const sized = encoder(),
    record = stampFor(sized, history)
  record.size = [3, 2]
  const held = history.size
  commitSubmitted(sized)
  record.size[0] = 9
  assert.deepEqual([history.size, history.size === held], [[3, 2], true], 'copied into its own')
})
