// A mesh no image drew, given another material, is held for it — a bounded time, never for a batch
// the session refused, never for another geometry in the same material (`unseen.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Batch, BatchState, Next } from './seats.ts'
import { LIVE_MS } from './residentWait.ts'
import { dressing, settleUnseen, unseenDraws } from './unseen.ts'

/** A mesh seated in one material, no image having drawn it, moving to a row of `entry`, its batch
 *  joining the session still. */
function moving(entry: object) {
  const mesh = {} as Mesh,
    batch = (worn: object) => ({ rows: {}, entry: worn }) as unknown as Batch
  const first = {},
    seat = { batch: batch(first), row: 0 },
    next: Next = { batch: batch(entry), row: 0, waited: 0 }
  const state = {
    unseen: new Set([mesh]),
    next: new Map([[mesh, [next]]]),
    seats: new Map([[mesh, seat]]),
    refusals: new Set<Batch>(),
    joining: new Set([next.batch]),
  } as unknown as BatchState
  return { mesh, seat, next, state }
}

test('a mesh no image drew waits for its last material till its batch joins, `LIVE_MS` at most', () => {
  const { mesh, next, state } = moving({})
  assert.equal(dressing(state, mesh), true, 'its batch joining')
  assert.equal(unseenDraws(state, next, LIVE_MS - 1), false)
  assert.equal(dressing(state, mesh), true)
  assert.equal(unseenDraws(state, next, 1), true, 'its wait over')
  assert.equal(dressing(state, mesh), false, 'held no more')
  const joined = moving({})
  joined.state.joining.clear()
  assert.equal(unseenDraws(joined.state, joined.next, 0), true, 'its batch joined')
})

test('a refused batch, the same material or an image drawn holds no mesh', () => {
  const refused = moving({})
  refused.state.refusals.add(refused.next.batch)
  assert.equal(dressing(refused.state, refused.mesh), false)
  assert.equal(unseenDraws(refused.state, refused.next, LIVE_MS), false, 'never drawn from it')
  const same = moving({})
  Object.assign(same.next.batch, { entry: same.seat.batch.entry })
  assert.equal(dressing(same.state, same.mesh), false, 'another geometry')
  const { mesh, state } = moving({})
  const held: Mesh[] = []
  const settle = (hidden: boolean, waits: boolean) =>
    settleUnseen(
      state,
      () => hidden,
      () => waits,
      (each) => void held.push(each),
    )
  settle(false, true)
  assert.deepEqual([held.length, state.unseen.size], [1, 1], 'held, unseen still')
  settle(true, false)
  assert.equal(state.unseen.size, 1, 'hidden by its change set: unseen still')
  settle(false, false)
  assert.equal(state.unseen.size, 0, 'the image draws it')
  assert.equal(dressing(state, mesh), false, 'on the screen, it keeps the row it draws from')
})
