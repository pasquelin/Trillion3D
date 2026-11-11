import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { stagedOutputBytes } from '../../../geometry/dag/layout.ts'
import { askingReadout } from '../../../geometry/residency/descentRequests.fixture.ts'
import {
  cardRequestCuts,
  cardCaptureSubmitted,
  cardsAsking,
  encodeCardRequests,
  releaseCardRequests,
  takeCardAsks,
} from './cardRequests.ts'

const RANKS = 8
const askingOut = (device: GPUDevice) => askingReadout(device, RANKS, 42, 3)

/** One capture's copy, of the pages `pages`, landed. */
async function capture(
  session: { frame: number },
  device: GPUDevice,
  out: GPUBuffer,
  pages: readonly number[] = [],
) {
  const encoder = device.createCommandEncoder()
  encodeCardRequests(session, device, encoder, out, RANKS, pages)
  device.queue.submit([encoder.finish()])
  cardCaptureSubmitted(session)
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
  assert.deepEqual(
    cardRequestCuts(session, handed).cuts,
    merged.cuts,
    'the same cuts while nothing changes',
  )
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
    size: stagedOutputBytes(RANKS),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  await capture(session, device, silent)
  assert.equal(cardRequestCuts(session, handed), handed, 'nothing asked yet')
  await capture(session, device, asking)
  const merged = cardRequestCuts(session, handed)
  assert.equal(merged.cuts.length, 1)
  session.frame++
  await capture(session, device, silent)
  assert.deepEqual(
    cardRequestCuts(session, handed).cuts,
    merged.cuts,
    'a silent copy keeps the cuts as they are',
  )
  session.frame += 100
  assert.equal(cardRequestCuts(session, handed), handed, 'a capture over holds no page')
  await capture(session, device, asking)
  assert.equal(cardRequestCuts(session, handed).cuts.length, 1, 'the next that asks comes back')
  releaseCardRequests(session)
})

test('the cards ask while their last asking copy stands, and no longer: the surfaces change as long', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 10 }
  assert.equal(cardsAsking(session), false, 'nothing landed')
  await capture(session, device, askingOut(device))
  assert.equal(cardsAsking(session), true)
  session.frame += 60
  assert.equal(cardsAsking(session), true, 'it stands for sixty images')
  session.frame += 1
  assert.equal(cardsAsking(session), false, 'and goes after them')
  releaseCardRequests(session)
})

/** The lists of pages the copies that asked hand back. */
function asks(session: object) {
  const lists: (readonly number[])[] = []
  takeCardAsks(session as { frame: number }, (pages) => void lists.push(pages))
  return lists
}

const silentOut = (device: GPUDevice) =>
  device.createBuffer({
    label: 'silent',
    size: stagedOutputBytes(RANKS),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })

test('a copy that asked hands back the pages its capture drew, once; one that asked nothing, none', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  await capture(session, device, silentOut(device), [5])
  assert.deepEqual(asks(session), [], 'a silent copy')
  await capture(session, device, askingOut(device), [3, 4])
  assert.deepEqual(asks(session), [[3, 4]])
  assert.deepEqual(asks(session), [], 'taken once')
  releaseCardRequests(session)
})

test('a capture whose copy finds no room in the ring counts as asking: what it lacked is not known', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  const silent = silentOut(device)
  // Four images in a row, none of whose copies has come back yet.
  for (let page = 0; page < 4; page++) {
    const encoder = device.createCommandEncoder()
    encodeCardRequests(session, device, encoder, silent, RANKS, [page])
    device.queue.submit([encoder.finish()])
    cardCaptureSubmitted(session)
  }
  await new Promise((done) => setTimeout(done, 0))
  assert.deepEqual(asks(session), [[3]], 'the fourth, past the three in flight')
  releaseCardRequests(session)
})
