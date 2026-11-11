import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { stagedOutputBytes } from '../../../geometry/dag/layout.ts'
import { askingReadout } from '../../../geometry/residency/descentRequests.fixture.ts'
import { countedRequests } from '../../../gpu/core/selection.fixture.ts'
import type { GpuCut } from '../../../gpu/core/selection.ts'
import {
  cardRequestCuts,
  cardCaptureSubmitted,
  cardsAsking,
  encodeCardRequests,
  releaseCardRequests,
} from './cardRequests.ts'

const RANKS = 8
const askingOut = (device: GPUDevice) => askingReadout(device, RANKS, 42, 3)

/** One capture's copy, landed. */
async function capture(session: { frame: number }, device: GPUDevice, out: GPUBuffer) {
  const encoder = device.createCommandEncoder()
  encodeCardRequests(session, device, encoder, out, RANKS)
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
  assert.deepEqual(countedRequests(merged.cuts[0]!.result.requests), [[42], [3], [7]])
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
  const shadows = { result: { requests: { pages: [1], counts: [1], priorities: [1], count: 1 } } }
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

test('a landing reads into the lists of the landing before last: a new cut each time, no list made', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  const handed = { cuts: [], first: null }
  const asking = askingOut(device)
  const landed: GpuCut[] = []
  for (let copy = 0; copy < 5; copy++) {
    await capture(session, device, asking)
    landed.push(cardRequestCuts(session, handed).cuts[0]!)
  }
  const lists = (at: number) => {
    const { pages, counts, priorities } = landed[at].result.requests
    return [pages, counts, priorities]
  }
  for (let at = 2; at < landed.length; at++) {
    assert.notEqual(landed[at], landed[at - 1], 'each landing is a new cut')
    assert.notEqual(lists(at)[0], lists(at - 1)[0], 'the cut before keeps its lists')
    lists(at).forEach((list, k) => assert.equal(list, lists(at - 2)[k], `landing ${at}, list ${k}`))
  }
  assert.deepEqual(countedRequests(landed[4].result.requests), [[42], [3], [7]])
  releaseCardRequests(session)
})

test('the readbacks with the cards’ cut behind them are one list the cards hold, written at each landing', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  const views = { cuts: [{ result: {} } as GpuCut], first: null }
  const asking = askingOut(device)
  await capture(session, device, asking)
  const merged = cardRequestCuts(session, views)
  for (let copy = 0; copy < 3; copy++) {
    await capture(session, device, asking)
    const again = cardRequestCuts(session, views)
    assert.equal(again, merged, `landing ${copy}: the same list`)
    assert.deepEqual([again.cuts.length, again.cuts[0]], [2, views.cuts[0]])
  }
  releaseCardRequests(session)
})
