// A history's stamp (`stampFor`, `stampRecord`) is its target's once the encoder that wrote it is
// submitted, never where it is dropped, nor where the history was reset since (`resetStamps`); each
// encoder's its own, whatever order they are submitted in; a list written into the target's own,
// never shared; the records pooled, taken again once their encoder is settled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { resetStamps, stampFor } from './stampOnSubmit.ts'
import { commitSubmitted, dropSubmitted } from './frameRetire.ts'

const encoder = () => ({}) as GPUCommandEncoder

test('a stamp lands at its encoder’s submit alone, each encoder’s its own', () => {
  const history = { seen: -1, turn: 0, size: [0, 0] }
  const dropped = encoder()
  Object.assign(stampFor(dropped, history), { seen: 4, turn: 1 })
  dropSubmitted(dropped)
  assert.deepEqual([history.seen, history.turn], [-1, 0], 'dropped: nothing')
  const first = encoder(),
    second = encoder()
  Object.assign(stampFor(first, history), { seen: 4, turn: 1 })
  Object.assign(stampFor(second, history), { seen: 5, turn: 0 })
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

// A reset between an image's encode and its submit — a cut, a release, a history dropped, while the
// image waits for its slot — leaves that image's stamp unapplied: it holds a history no longer there.
test('a history reset between an encode and its submit takes none of that image’s stamp', () => {
  const history = { seen: -1 }
  const waiting = encoder()
  stampFor(waiting, history).seen = 7
  resetStamps(history)
  commitSubmitted(waiting)
  assert.equal(history.seen, -1, 'reset since: not applied')
  const next = encoder()
  stampFor(next, history).seen = 8
  commitSubmitted(next)
  assert.equal(history.seen, 8, 'one encoded after the reset lands')
})

test('the records are pooled: one taken again once its encoder is settled', () => {
  const history = { seen: -1 }
  const first = encoder()
  const record = stampFor(first, history)
  record.seen = 1
  commitSubmitted(first)
  const dropped = encoder()
  assert.equal(stampFor(dropped, history), record, 'the committed one taken again')
  dropSubmitted(dropped)
  assert.equal(stampFor(encoder(), history), record, 'and the abandoned one')
})

test('a steady stamp makes nothing', () => {
  const history = { seen: -1, size: [0, 0] }
  const held = encoder()
  const run = (i: number) => {
    const next = stampFor(held, history)
    next.seen = i
    const size = (next.size ??= [0, 0])
    size[0] = i & 7
    size[1] = i & 3
  }
  const bytes = grown(run, [stampFor])
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} stamps`)
})
