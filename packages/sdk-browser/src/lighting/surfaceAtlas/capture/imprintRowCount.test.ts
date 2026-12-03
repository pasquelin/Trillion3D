import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { IMPRINT_COUNT, IMPRINT_COUNT_WORDS } from './imprintDescentWgsl.ts'
import {
  imprintRowCountDropped,
  imprintRowCountSubmitted,
  encodeImprintRowCount,
  releaseImprintRowCount,
  takeImprintRowsShort,
} from './imprintRowCount.ts'

const ROOM = 100

/** A session whose words of diagnostic are kept, its device, and the counters of a capture that counted `rows`. */
function capturing() {
  const device = fakeDevice().device as unknown as GPUDevice
  const said: { phase: string; details: Record<string, unknown> }[] = []
  const session = {
    run: {},
    diag: {
      engineDiagnostic: (phase: string, _message: string, details: Record<string, unknown>) =>
        void said.push({ phase, details }),
    },
  }
  const counted = device.createBuffer({
    label: 'counters',
    size: IMPRINT_COUNT_WORDS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  const words = new Uint32Array((counted as unknown as { data: Uint8Array }).data.buffer)
  /** One capture of `rows` rows, its copy landed. */
  const capture = async (rows: number) => {
    words[IMPRINT_COUNT.rows] = rows
    const encoder = device.createCommandEncoder()
    encodeImprintRowCount(session, device, encoder, counted, ROOM)
    device.queue.submit([encoder.finish()])
    imprintRowCountSubmitted(session.run)
    await new Promise((done) => setTimeout(done, 0))
  }
  return { session, said, capture, device, counted }
}

test('a capture within its room says nothing', async () => {
  const { session, said, capture } = capturing()
  await capture(ROOM)
  await capture(1)
  assert.deepEqual(said, [])
  assert.equal(takeImprintRowsShort(session.run), false)
  releaseImprintRowCount(session.run)
})

test('a capture past its room is said once, with the numbers, and drawn again once', async () => {
  const { session, said, capture } = capturing()
  await capture(ROOM + 1)
  await capture(ROOM + 50)
  assert.equal(said.length, 1)
  assert.equal(said[0]!.phase, 'imprint-capture-rows')
  assert.equal(said[0]!.details.room, ROOM)
  assert.equal(said[0]!.details.wanted, ROOM + 1)
  assert.equal(takeImprintRowsShort(session.run), true)
  assert.equal(takeImprintRowsShort(session.run), false, 'told once')
  await capture(ROOM + 900)
  assert.equal(takeImprintRowsShort(session.run), false, 'and no more')
  releaseImprintRowCount(session.run)
})

test('a copy whose image was never sent is read never', async () => {
  const { session, device, counted, said } = capturing()
  const encoder = device.createCommandEncoder()
  new Uint32Array((counted as unknown as { data: Uint8Array }).data.buffer)[IMPRINT_COUNT.rows] =
    ROOM + 1
  encodeImprintRowCount(session, device, encoder, counted, ROOM)
  imprintRowCountDropped(session.run)
  imprintRowCountSubmitted(session.run)
  await new Promise((done) => setTimeout(done, 0))
  assert.deepEqual(said, [])
  releaseImprintRowCount(session.run)
})
