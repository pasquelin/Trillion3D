import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { stagedOutputBytes } from '../../../geometry/dag/layout.ts'
import { askingReadout } from '../../../geometry/residency/descentRequests.fixture.ts'
import { countedRequests } from '../../../gpu/core/selection.fixture.ts'
import type { GpuCut } from '../../../gpu/core/selection.ts'
import {
  imprintRequestCuts,
  imprintCaptureSubmitted,
  imprintsAsking,
  encodeImprintRequests,
  releaseImprintRequests,
  takeImprintAsks,
} from './imprintRequests.ts'

const RANKS = 8
const askingOut = (device: GPUDevice) => askingReadout(device, RANKS, 42, 3)

/** A readout that asks nothing. */
const silentOut = (device: GPUDevice) =>
  device.createBuffer({
    label: 'silent',
    size: stagedOutputBytes(RANKS),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })

/** One capture's copy, of the pages `pages`, submitted. */
function submitCopy(
  session: { frame: number },
  device: GPUDevice,
  out: GPUBuffer,
  pages: readonly number[] = [],
) {
  const encoder = device.createCommandEncoder()
  encodeImprintRequests(session, device, encoder, out, RANKS, pages)
  device.queue.submit([encoder.finish()])
  imprintCaptureSubmitted(session)
}

const landing = () => new Promise((done) => setTimeout(done, 0))

/** One capture's copy, of the pages `pages`, landed. */
async function capture(
  session: { frame: number },
  device: GPUDevice,
  out: GPUBuffer,
  pages: readonly number[] = [],
) {
  submitCopy(session, device, out, pages)
  await landing()
}

test('the leaves an imprint lacks reach the streaming behind the views’ readbacks', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  const handed = { cuts: [], first: null }
  assert.equal(imprintRequestCuts(session, handed), handed, 'nothing landed yet')
  await capture(session, device, askingOut(device))
  const merged = imprintRequestCuts(session, handed)
  assert.equal(merged.cuts.length, 1)
  assert.deepEqual(countedRequests(merged.cuts[0]!.result.requests), [[42], [3], [7]])
  assert.deepEqual(
    imprintRequestCuts(session, handed).cuts,
    merged.cuts,
    'the same cuts while nothing changes',
  )
  releaseImprintRequests(session)
  assert.equal(imprintRequestCuts(session, handed), handed, 'none once released')
})

test('the shadows’ requests stay in the list an imprint’s join', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  const shadows = { result: { requests: { pages: [1], counts: [1], priorities: [1], count: 1 } } }
  const handed = { cuts: [shadows], first: null } as unknown as Parameters<
    typeof imprintRequestCuts
  >[1]
  await capture(session, device, askingOut(device))
  const merged = imprintRequestCuts(session, handed)
  assert.equal(merged.cuts[0], shadows)
  assert.equal(merged.cuts.length, 2)
  releaseImprintRequests(session)
})

test('a copy that asks nothing changes no readback, and what was asked goes after a while', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  const handed = { cuts: [], first: null }
  const asking = askingOut(device)
  const silent = silentOut(device)
  await capture(session, device, silent)
  assert.equal(imprintRequestCuts(session, handed), handed, 'nothing asked yet')
  await capture(session, device, asking)
  const merged = imprintRequestCuts(session, handed)
  assert.equal(merged.cuts.length, 1)
  session.frame++
  await capture(session, device, silent)
  assert.deepEqual(
    imprintRequestCuts(session, handed).cuts,
    merged.cuts,
    'a silent copy keeps the cuts as they are',
  )
  session.frame += 100
  assert.equal(imprintRequestCuts(session, handed), handed, 'a capture over holds no page')
  await capture(session, device, asking)
  assert.equal(imprintRequestCuts(session, handed).cuts.length, 1, 'the next that asks comes back')
  releaseImprintRequests(session)
})

test('the imprints ask while their last asking copy stands, and no longer: the surfaces change as long', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 10 }
  assert.equal(imprintsAsking(session), false, 'nothing landed')
  await capture(session, device, askingOut(device))
  assert.equal(imprintsAsking(session), true)
  session.frame += 60
  assert.equal(imprintsAsking(session), true, 'it stands for sixty images')
  session.frame += 1
  assert.equal(imprintsAsking(session), false, 'and goes after them')
  releaseImprintRequests(session)
})

test('a landing reads into the lists of the landing before last: a new cut each time, no list made', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  const handed = { cuts: [], first: null }
  const asking = askingOut(device)
  const landed: GpuCut[] = []
  for (let copy = 0; copy < 5; copy++) {
    await capture(session, device, asking)
    landed.push(imprintRequestCuts(session, handed).cuts[0]!)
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
  releaseImprintRequests(session)
})

test('the readbacks with the imprints’ cut behind them are one list the imprints hold, written at each landing', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  const views = { cuts: [{ result: {} } as GpuCut], first: null }
  const asking = askingOut(device)
  await capture(session, device, asking)
  const merged = imprintRequestCuts(session, views)
  for (let copy = 0; copy < 3; copy++) {
    await capture(session, device, asking)
    const again = imprintRequestCuts(session, views)
    assert.equal(again, merged, `landing ${copy}: the same list`)
    assert.deepEqual([again.cuts.length, again.cuts[0]], [2, views.cuts[0]])
  }
  releaseImprintRequests(session)
})

/** The pages the copies that asked hand back, in the order they landed. */
function asks(session: { frame: number }) {
  const pages: number[] = []
  takeImprintAsks(session, (page) => void pages.push(page))
  return pages
}

test('a copy that asked hands back the pages its capture drew, once; one that asked nothing, none', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  await capture(session, device, silentOut(device), [5])
  assert.deepEqual(asks(session), [], 'a silent copy')
  await capture(session, device, askingOut(device), [3, 4])
  assert.deepEqual(asks(session), [3, 4])
  assert.deepEqual(asks(session), [], 'taken once')
  releaseImprintRequests(session)
})

test('each copy in flight keeps the pages it was marked with, the capture writing its one list again for the next', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  const asking = askingOut(device)
  const pages = [3, 4]
  submitCopy(session, device, asking, pages)
  pages.length = 1
  pages[0] = 7
  submitCopy(session, device, asking, pages)
  pages[0] = 9
  await landing()
  assert.deepEqual(asks(session), [3, 4, 7], 'each copy’s own pages, in the order they landed')
  releaseImprintRequests(session)
})

test('a capture whose copy finds no room in the ring counts as asking: what it lacked is not known', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const session = { frame: 0 }
  const silent = silentOut(device)
  // Four images in a row, none of whose copies has come back yet.
  for (let page = 0; page < 4; page++) submitCopy(session, device, silent, [page])
  await landing()
  assert.deepEqual(asks(session), [3], 'the fourth, past the three in flight')
  releaseImprintRequests(session)
})
