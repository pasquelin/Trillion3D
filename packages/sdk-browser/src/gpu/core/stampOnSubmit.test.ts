// A history's stamp (`stampFor`, `stampRecord`) is its target's once the encoder that wrote it is
// submitted, never where it is dropped, nor where the history — or one linked to it — was reset since
// (`resetHistory`, `linkHistories`); each encoder's its own, whatever order they are submitted in; a
// list written into the target's own, never shared; the records pooled and emptied as they are taken
// again, so nothing an earlier image or the history before a reset wrote is ever applied.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { linkHistories, resetHistory, stampFor } from './stampOnSubmit.ts'
import { commitSubmitted, dropSubmitted } from './frameRetire.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

const encoder = () => ({}) as GPUCommandEncoder

test('a stamp lands at its encoder’s submit alone, each encoder’s its own', () => {
  const history = { seen: -1, turn: 0, size: [0, 0] }
  const dropped = encoder()
  stampFor(dropped, history).set('seen', 4)
  dropSubmitted(dropped)
  assert.equal(history.seen, -1, 'dropped: nothing')
  const first = encoder(),
    second = encoder()
  stampFor(first, history).set('seen', 4)
  stampFor(second, history).set('seen', 5)
  commitSubmitted(first)
  assert.equal(history.seen, 4, 'the first encoder’s')
  commitSubmitted(second)
  assert.equal(history.seen, 5)
  const sized = encoder()
  const size = stampFor(sized, history).list('size', 2)
  size[0] = 3
  size[1] = 2
  const held = history.size
  commitSubmitted(sized)
  size[0] = 9
  assert.deepEqual([history.size, history.size === held], [[3, 2], true], 'copied into its own')
})

// A reset between an image's encode and its submit — a cut, a release, a history dropped, while the
// image waits for its slot — leaves that image's stamp unapplied, and so does a reset of a history
// linked to it (a pass's state and its ring).
test('a history reset between an encode and its submit takes none of that image’s stamp', () => {
  const state = { seen: -1 },
    ring = { last: -1 }
  linkHistories(state, ring)
  const waiting = encoder()
  stampFor(waiting, state).set('seen', 7)
  stampFor(waiting, ring).set('last', 3)
  resetHistory(state, { seen: -1 })
  commitSubmitted(waiting)
  assert.deepEqual([state.seen, ring.last], [-1, -1], 'reset since, the pair with it')
  const next = encoder()
  stampFor(next, state).set('seen', 8)
  commitSubmitted(next)
  assert.equal(state.seen, 8, 'one encoded after the reset lands')
})

// A record taken again — by another encoder, or by its own after a reset — holds nothing of what was
// written before: image B, which wrote one field after a reset, never puts back image A's others.
test('a record taken again holds nothing of what an earlier image or the history before a reset wrote', () => {
  const history = { seen: -1, kept: true, stood: 0 }
  const a = encoder()
  const full = stampFor(a, history)
  full.set('seen', 4)
  full.set('kept', true)
  full.set('stood', 2)
  commitSubmitted(a)
  resetHistory(history, { seen: -1, kept: false, stood: 0 })
  const b = encoder()
  stampFor(b, history).set('stood', 1)
  commitSubmitted(b)
  assert.deepEqual(history, { seen: -1, kept: false, stood: 1 }, 'B’s one field alone')
  // The same encoder writes, the history is reset, it writes again: the first write is gone.
  const c = encoder()
  stampFor(c, history).set('stood', 5)
  resetHistory(history, { stood: 0 })
  stampFor(c, history).set('seen', 6)
  commitSubmitted(c)
  assert.deepEqual(history, { seen: 6, kept: false, stood: 0 })
})

test('the records are pooled: one taken again once its encoder is settled, which it then lets go', () => {
  const history = { seen: -1 }
  const first = encoder()
  const record = stampFor(first, history)
  commitSubmitted(first)
  const dropped = encoder()
  assert.equal(stampFor(dropped, history), record, 'the committed one taken again')
  dropSubmitted(dropped)
  assert.equal(stampFor(encoder(), history), record, 'and the abandoned one')
})

// A steady frame: a new encoder each image, submitted or dropped. What the stamp adds to the frame's
// own work (its encoder, its submit) is measured: nothing.
test('a steady stamp makes nothing, encoder after encoder', () => {
  const history = { seen: -1, size: [0, 0] }
  const encoders = Array.from({ length: 1 << 19 }, encoder)
  let at = 0
  const frame = (stamp: boolean) => (i: number) => {
    const e = encoders[at++ % encoders.length]!
    if (stamp) {
      const next = stampFor(e, history)
      next.set('seen', i)
      const size = next.list('size', 2)
      size[0] = i & 7
      size[1] = i & 3
    }
    if (i & 1) commitSubmitted(e)
    else dropSubmitted(e)
  }
  const bare = grown(frame(false), [commitSubmitted, dropSubmitted])
  const stamped = grown(frame(true), [commitSubmitted, dropSubmitted, stampFor])
  assert.ok(stamped - bare < SAMPLES, `${stamped - bare} bytes over ${SAMPLES} images`)
})

// A burst of encoders in flight takes a slot each; once they settle — one submitted, one dropped —,
// no slot holds what it carried, though no later encoder takes those slots again.
test('a record is emptied as its encoder settles, applied or dropped', async () => {
  const history: { light?: object } = {}
  const held = (() => {
    const first = encoder(),
      submitted = encoder(),
      dropped = encoder()
    const lights = [{}, {}, {}]
    stampFor(first, history).set('light', lights[0])
    stampFor(submitted, history).set('light', lights[1])
    stampFor(dropped, history).set('light', lights[2])
    commitSubmitted(first)
    commitSubmitted(submitted)
    dropSubmitted(dropped)
    history.light = undefined
    return lights.map((light) => new WeakRef(light))
  })()
  assert.ok(await collectUntil(() => held.every((light) => !light.deref())), 'none held')
})

// An encoder dropped, its slot free: the slot holds it no more, and it is collected.
test('a slot lets go of its encoder once that encoder settled', async () => {
  const history = { seen: -1 }
  const held = (() => {
    const dropped = encoder()
    stampFor(dropped, history).set('seen', 1)
    dropSubmitted(dropped)
    return new WeakRef(dropped)
  })()
  assert.ok(await collectUntil(() => !held.deref()), 'collected')
})
