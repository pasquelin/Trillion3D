// What a reference capture waits for after each frame (`readbacksLanded`, #1573): every readback
// sent on the device — each ring's, a chained ring's once its caller reads it, a lone read — has
// landed, whatever the order and the time the device answers them in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createReadbackRing } from './readbackRing.ts'
import { readbackFlying, readbacksLanded } from './readbackLandings.ts'
import { deviceFace, sessionHandle } from './sessionHandle.ts'

/** `turns` turns of the event loop. */
async function turns(count: number) {
  for (let k = 0; k < count; k++) await new Promise((resolve) => setImmediate(resolve))
}

/** `buffer` answering its mapping `late` turns of the event loop after the device would. */
function answersLate(buffer: GPUBuffer, late: number) {
  const map = buffer.mapAsync.bind(buffer)
  buffer.mapAsync = async (...args) => {
    await turns(late)
    return map(...args)
  }
}

test("every ring's readbacks, chained or not, and the lone reads have landed, in whatever order the device answers", async () => {
  for (const lates of [
    [0, 0, 0],
    [5, 1, 3],
    [1, 6, 0],
  ]) {
    const { device } = fakeDevice()
    const read: string[] = []
    const plain = createReadbackRing(device, { label: 'plain', bytes: 4, count: 2 }, () =>
      read.push('plain'),
    )
    let behind = Promise.resolve()
    const chained = createReadbackRing(
      device,
      {
        label: 'chained',
        bytes: 4,
        count: 2,
        chain(run) {
          behind = behind.then(() => turns(2)).then(run)
        },
      },
      () => read.push('chained'),
    )
    answersLate(plain.take()!, lates[0]!)
    plain.submitted()
    answersLate(chained.take()!, lates[1]!)
    chained.submitted()
    readbackFlying(
      device,
      turns(lates[2]!).then(() => read.push('lone')),
    )
    await readbacksLanded(device)
    assert.deepEqual(read.sort(), ['chained', 'lone', 'plain'], `answered late by ${lates}`)
    plain.destroy()
    chained.destroy()
  }
})

test('a readback a landing sends while it is waited for is waited for before it is held, and nothing once all landed', async () => {
  const { device } = fakeDevice()
  let reads = 0
  const ring = createReadbackRing(device, { label: 'r', bytes: 4, count: 2 }, () => {
    if (++reads > 1) return
    // The first answer asks another, as a feedback that asks again does: sent during the wait.
    answersLate(ring.take()!, 3)
    ring.submitted()
  })
  answersLate(ring.take()!, 1)
  ring.submitted()
  await readbacksLanded(device)
  assert.equal(reads, 2, 'the one in flight when asked, and the one its landing sent')
  await readbacksLanded(device)
  assert.equal(reads, 2, 'none in flight: held at once')
  await readbacksLanded(undefined)
  ring.destroy()
})

test("a session waits for its own readbacks and its faces', never another session's on the same device", async () => {
  const { device } = fakeDevice()
  const mine = sessionHandle(device, '@t3d:1').device,
    theirs = sessionHandle(device, '@t3d:2').device
  const never = createReadbackRing(theirs, { label: 'theirs', bytes: 4, count: 1 }, () => {})
  never.take()!.mapAsync = () => new Promise(() => {})
  never.submitted()
  let read = false
  const face = deviceFace(mine, {})
  const own = createReadbackRing(face, { label: 'mine', bytes: 4, count: 1 }, () => (read = true))
  answersLate(own.take()!, 2)
  own.submitted()
  await readbacksLanded(mine)
  assert.ok(read, "the face's ring is the session's")
  own.destroy()
  never.destroy()
})

/** A stop that never stops a wait, counting how often it is read: once a round of
 *  `readbacksLanded`, and once a wake of each ring waited for. Past 50 reads it stops the wait, so
 *  one that would never end fails instead of holding the test. */
function counted() {
  let reads = 0
  return {
    get aborted() {
      return ++reads > 50
    },
    reads: () => reads,
  }
}

test('a ring is counted only while a readback of it flies: one never destroyed is not kept', async () => {
  const { device } = fakeDevice()
  let read = false
  const ring = createReadbackRing(device, { label: 'r', bytes: 4, count: 1 }, () => (read = true))
  const before = counted()
  await readbacksLanded(device, before)
  assert.equal(before.reads(), 1, 'none before a readback is sent: one round finds nothing')
  answersLate(ring.take()!, 2)
  ring.submitted()
  await readbacksLanded(device)
  assert.ok(read, 'waited for while it flies')
  const after = counted()
  await readbacksLanded(device, after)
  assert.equal(after.reads(), 1, 'none once it landed: one round finds nothing')
})

test('a lone read refused is no longer counted, its refusal left to its caller', async () => {
  const { device } = fakeDevice()
  const refused = new Error('refused')
  const mapping = Promise.reject(refused)
  readbackFlying(device, mapping)
  await assert.rejects(mapping, refused)
  await turns(1)
  const stop = counted()
  await readbacksLanded(device, stop)
  assert.equal(stop.reads(), 1, 'one round finds nothing')
})

test('a wait stopped is given up at its next round, a stream of readbacks that never ends included', async () => {
  const { device } = fakeDevice()
  let reads = 0
  const ring = createReadbackRing(device, { label: 'r', bytes: 4, count: 2 }, () => {
    reads++
    // Each answer asks another: a stream that never ends while the ring lives.
    answersLate(ring.take()!, 1)
    ring.submitted()
  })
  answersLate(ring.take()!, 1)
  ring.submitted()
  const stop = new AbortController()
  const waited = readbacksLanded(device, stop.signal)
  await turns(6)
  assert.ok(reads > 1, 'the stream runs')
  stop.abort()
  await waited
  ring.destroy()
})
