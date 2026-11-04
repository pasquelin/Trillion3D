import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  copiedWords,
  countWord,
  priorityWord,
  SELECTION_HEADER_WORDS,
} from '../../../geometry/dag/readoutWords.ts'
import {
  cardRequestCuts,
  cardRequestRanks,
  cardRequestsSubmitted,
  encodeCardRequests,
  releaseCardRequests,
} from './cardRequests.ts'

/** A readout of ${RANKS} ranks that asks for one leaf: 3 pages from page 42, at priority word 7. */
const RANKS = 8
function askingOut(device: GPUDevice) {
  const out = device.createBuffer({
    label: 'out',
    size: 4 * copiedWords(RANKS),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  const words = new Uint32Array((out as unknown as { data: Uint8Array }).data.buffer)
  words[0] = 1
  words[SELECTION_HEADER_WORDS] = 42
  words[priorityWord(RANKS)] = 7
  words[countWord(RANKS)] = 3
  return out
}

/** One capture's copy, landed. */
async function capture(session: { frame: number }, device: GPUDevice, out: GPUBuffer) {
  const encoder = device.createCommandEncoder()
  encodeCardRequests(session, device, encoder, out, RANKS)
  device.queue.submit([encoder.finish()])
  cardRequestsSubmitted(session)
  await new Promise((done) => setTimeout(done, 0))
}

test('the leaves a card lacks reach the streaming behind the views’ readbacks', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  const handed = { cuts: [], first: null }
  assert.equal(cardRequestCuts(session, handed), handed, 'nothing landed yet')
  await capture(session, device, askingOut(device))
  const merged = cardRequestCuts(session, handed)
  assert.equal(merged.cuts.length, 1)
  assert.deepEqual(merged.cuts[0]!.result.requests, { pages: [42], counts: [3], priorities: [7] })
  assert.equal(cardRequestCuts(session, handed), merged, 'the same list while nothing changes')
  releaseCardRequests(session)
  assert.equal(cardRequestCuts(session, handed), handed, 'none once released')
})

test('the shadows’ requests stay in the list a card’s join', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  const shadows = { result: { requests: { pages: [1], counts: [1], priorities: [1] } } }
  const handed = { cuts: [shadows], first: null } as unknown as Parameters<
    typeof cardRequestCuts
  >[1]
  await capture(session, device, askingOut(device))
  const merged = cardRequestCuts(session, handed)
  assert.equal(merged.cuts[0], shadows)
  assert.equal(merged.cuts.length, 2)
  releaseCardRequests(session)
})

test('a copy that asks nothing changes no readback, and what was asked goes after a while', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  const handed = { cuts: [], first: null }
  const asking = askingOut(device)
  const silent = device.createBuffer({
    label: 'silent',
    size: 4 * copiedWords(RANKS),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  await capture(session, device, silent)
  assert.equal(cardRequestCuts(session, handed), handed, 'nothing asked yet')
  await capture(session, device, asking)
  const merged = cardRequestCuts(session, handed)
  assert.equal(merged.cuts.length, 1)
  session.frame++
  await capture(session, device, silent)
  assert.equal(cardRequestCuts(session, handed), merged, 'a silent copy keeps the list as it is')
  session.frame += 100
  assert.equal(cardRequestCuts(session, handed), handed, 'a capture over holds no page')
  await capture(session, device, asking)
  assert.equal(cardRequestCuts(session, handed).cuts.length, 1, 'the next that asks comes back')
  releaseCardRequests(session)
})

test('the readout is small whatever the cut’s list', () => {
  assert.equal(cardRequestRanks(8), 8)
  assert.equal(cardRequestRanks(1 << 20), 1 << 14)
})
