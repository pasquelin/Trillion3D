import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { CARD_COUNT, CARD_COUNT_WORDS } from './cardDescentWgsl.ts'
import {
  cardRowCountDropped,
  cardRowCountSubmitted,
  encodeCardRowCount,
  releaseCardRowCount,
  takeCardRowsShort,
} from './cardRowCount.ts'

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
    size: CARD_COUNT_WORDS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  const words = new Uint32Array((counted as unknown as { data: Uint8Array }).data.buffer)
  /** One capture of `rows` rows, its copy landed. */
  const capture = async (rows: number) => {
    words[CARD_COUNT.rows] = rows
    const encoder = device.createCommandEncoder()
    encodeCardRowCount(session, device, encoder, counted, ROOM)
    device.queue.submit([encoder.finish()])
    cardRowCountSubmitted(session.run)
    await new Promise((done) => setTimeout(done, 0))
  }
  return { session, said, capture, device, counted }
}

test('a capture within its room says nothing', async () => {
  const { session, said, capture } = capturing()
  await capture(ROOM)
  await capture(1)
  assert.deepEqual(said, [])
  assert.equal(takeCardRowsShort(session.run), false)
  releaseCardRowCount(session.run)
})

test('a capture past its room is said once, with the numbers, and drawn again once', async () => {
  const { session, said, capture } = capturing()
  await capture(ROOM + 1)
  await capture(ROOM + 50)
  assert.equal(said.length, 1)
  assert.equal(said[0]!.phase, 'card-capture-rows')
  assert.equal(said[0]!.details.room, ROOM)
  assert.equal(said[0]!.details.wanted, ROOM + 1)
  assert.equal(takeCardRowsShort(session.run), true)
  assert.equal(takeCardRowsShort(session.run), false, 'told once')
  await capture(ROOM + 900)
  assert.equal(takeCardRowsShort(session.run), false, 'and no more')
  releaseCardRowCount(session.run)
})

test('a copy whose image was never sent is read never', async () => {
  const { session, device, counted, said } = capturing()
  const encoder = device.createCommandEncoder()
  new Uint32Array((counted as unknown as { data: Uint8Array }).data.buffer)[CARD_COUNT.rows] =
    ROOM + 1
  encodeCardRowCount(session, device, encoder, counted, ROOM)
  cardRowCountDropped(session.run)
  cardRowCountSubmitted(session.run)
  await new Promise((done) => setTimeout(done, 0))
  assert.deepEqual(said, [])
  releaseCardRowCount(session.run)
})
