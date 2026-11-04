// The ring of the work outside the images (`outside.ts`): let go, never destroyed, as the last
// reader closes or when no pair is left free, another made for the next round that may be
// sampled; the round under way as the last reader closes is dropped unread.
import test from 'node:test'
import assert from 'node:assert/strict'
import { frameOf, openOutside, outside, timedSession } from './imageTimer.fixture.ts'
import { openTime } from '../window.ts'
import { QUERY_SET_SIZE } from './querySetSize.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

/** The pairs of one ring: every one of them taken by a pass no sampled round hears. */
const PAIRS = QUERY_SET_SIZE / 2

test('a reader closed with every pair held: the next one times its first round', async () => {
  const session = timedSession()
  const { rt, time } = session
  let reader = openTime(time)
  const held: ReturnType<typeof openOutside>[] = []
  frameOf(rt, () => {
    for (let k = 0; k < PAIRS; k++) held.push(openOutside(session, 1, 2))
  })
  reader.close()
  // Submitted while no reader is open: no round hears them.
  for (const work of held) work.submit()
  reader = openTime(time)
  frameOf(rt, () => assert.ok(outside(session, 5, 7), 'a pair free'))
  frameOf(rt)
  await reader.flush()
  frameOf(rt)
  const { images } = reader.read()!
  reader.close()
  assert.deepEqual(
    images.map(({ outsideMs }) => outsideMs),
    [2, 0],
  )
})

test('2048 passes never submitted: their ring is let go, another made, the rounds after timed', async () => {
  const session = timedSession()
  const { f, rt, time } = session
  const reader = openTime(time)
  frameOf(rt, () => {
    for (let k = 0; k < PAIRS; k++) openOutside(session, 1, 2)
  })
  const sets = f.querySets.length
  frameOf(rt, () => assert.equal(outside(session, 3, 4), false, 'none free: the round given up'))
  frameOf(rt, () => assert.ok(outside(session, 5, 8), 'a pair of the new ring'))
  frameOf(rt)
  await reader.flush()
  frameOf(rt)
  const { images, gpu } = reader.read()!
  reader.close()
  assert.equal(f.querySets.length, sets + 1, 'one query set more, the first one never destroyed')
  assert.deepEqual(
    images.map(({ outsideMs }) => outsideMs),
    [0, null, 3, 0],
  )
  assert.equal(gpu.droppedSamples, 1)
})

test('a buffer whose pass held a pair of a ring let go, sent in an admitted round, gives that round up', () => {
  const session = timedSession()
  const { rt, time, device } = session
  const reader = openTime(time)
  let old!: GPUCommandBuffer
  frameOf(rt, () => {
    old = openOutside(session, 1, 2).encoder.finish()
    for (let k = 1; k < PAIRS; k++) openOutside(session, 1, 2)
    assert.equal(openOutside(session, 1, 2).timed, false, 'no pair left: the ring let go')
  })
  frameOf(rt, () => {
    assert.ok(rt.timing.outside!.admitted)
    device.queue.submit([old])
    assert.equal(rt.timing.outside!.whole, false)
  })
  reader.close()
})

test('the last reader closed mid-round: the round under way is dropped, nothing resolved nor read back', () => {
  const session = timedSession()
  const { f, rt, time } = session
  const reader = openTime(time)
  frameOf(rt, () => outside(session, 1, 2))
  const timer = rt.timing.outside!
  let resolves = 0
  frameOf(rt, () => {
    outside(session, 3, 4)
    resolves = f.resolves.length
    reader.close()
  })
  assert.equal(f.resolves.length, resolves, 'nothing resolved at the close')
  assert.deepEqual(timer.state.pending, [1], 'the first round alone in flight: no readback taken')
})
