// A descent's requests come back through its ring of readbacks (`descentRequests`): each copy in flight — three at
// once — lands read at the ranks and the image it was taken at, though the tags they fly with are the owner's records,
// written again as the ring's buffers come round; the rise of the nodes asked past the budget is one record written at
// each rise. Defect this test catches: a tag written into while its copy flies (a landing read at another copy's
// ranks or image), a record made at each rise, or a landing read past its copy in a buffer made larger for an
// earlier one (requests the counter names past its ranks read from that copy's words). At a compaction of the session's
// ranks, the landed cut and the copies on their way, at the ranks before, are let go: none is read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { countedRequests } from '../../gpu/core/selection.fixture.ts'
import { listWords, PEAK_NODES } from '../dag/readoutWords.ts'
import { OUT_COUNT } from '../dag/layout.ts'
import { askingReadout } from './descentRequests.fixture.ts'
import { descentRequests } from './descentRequests.ts'

/** A readout of `ranks` ranks asking page `page`, its nodes asked past the budget `peak`. */
function readout(device: GPUDevice, ranks: number, page: number, peak: number) {
  const out = askingReadout(device, ranks, page, 1)
  new Uint32Array((out as unknown as { data: Uint8Array }).data.buffer)[
    listWords(ranks) + PEAK_NODES
  ] = peak
  return out
}

/** The copy of `out`, of `ranks` ranks, at image `frame`, submitted. */
function copy(
  requests: ReturnType<typeof descentRequests>,
  owner: object,
  device: GPUDevice,
  [out, ranks, frame]: readonly [GPUBuffer, number, number],
) {
  const encoder = device.createCommandEncoder()
  requests.encode(owner, device, encoder, out, ranks, frame)
  device.queue.submit([encoder.finish()])
  requests.submitted(owner)
}

const tick = () => new Promise((done) => setTimeout(done, 0))

test('three copies in flight land each at its own ranks and image, under tags the owner writes again', async () => {
  let land = () => {}
  const mapping = new Promise<void>((done) => (land = done))
  const device = fakeDevice({ mapping }).device as unknown as GPUDevice
  const requests = descentRequests('test descent requests', 1),
    owner = {}
  // The first copy's nodes past the budget lie where its own ranks put them: read at the last copy's, they are none.
  const flights = [
    [readout(device, 8, 41, 30), 8, 1],
    [readout(device, 16, 42, 20), 16, 2],
    [readout(device, 32, 43, 10), 32, 3],
  ] as const
  for (const flight of flights) copy(requests, owner, device, flight)
  assert.equal(requests.flying(owner), true)
  land()
  await tick()
  assert.equal(requests.peakNodes(owner), 30, 'the first copy read at its own ranks')
  assert.deepEqual(countedRequests(requests.landed(owner, 4)!.result.requests), [[43], [1], [7]])
  assert.equal(requests.landed(owner, 5), undefined, 'the last copy is of image 3')
  // The ring's buffers come round: each later copy lands read at its own ranks and image again.
  for (const [ranks, frame, page] of [
    [16, 10, 50],
    [8, 11, 51],
    [32, 12, 52],
    [8, 13, 53],
  ] as const) {
    copy(requests, owner, device, [readout(device, ranks, page, 0), ranks, frame])
    await tick()
    const cut = requests.landed(owner, frame + 1)
    assert.deepEqual(countedRequests(cut!.result.requests), [[page], [1], [7]], `image ${frame}`)
    assert.equal(requests.landed(owner, frame + 2), undefined, `image ${frame}: its own image`)
  }
  // Three in flight again over the buffers made, one made anew for ranks it is too small for: their tags come round.
  const again = [
    [readout(device, 8, 61, 60), 8, 20],
    [readout(device, 16, 62, 50), 16, 21],
    [readout(device, 32, 63, 40), 32, 22],
  ] as const
  for (const flight of again) copy(requests, owner, device, flight)
  await tick()
  assert.equal(requests.peakNodes(owner), 60, 'the first of them read at its own ranks')
  assert.deepEqual(countedRequests(requests.landed(owner, 23)!.result.requests), [[63], [1], [7]])
  assert.equal(requests.landed(owner, 24), undefined, 'the last of them is of image 22')
  requests.release(owner)
})

test('the rise of the nodes asked past the budget is one record, written at each rise', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const requests = descentRequests('test descent peaks'),
    owner = {}
  copy(requests, owner, device, [readout(device, 8, 1, 30), 8, 0])
  await tick()
  const rise = requests.peakRise(owner)
  assert.deepEqual(rise, { from: 0, to: 30 })
  assert.equal(requests.peakRise(owner), undefined, 'no rise since')
  copy(requests, owner, device, [readout(device, 8, 1, 45), 8, 1])
  await tick()
  assert.equal(requests.peakRise(owner), rise, 'the same record')
  assert.deepEqual(rise, { from: 30, to: 45 }, 'written with the new rise')
  requests.release(owner)
})

test('a copy landed in a buffer made for more ranks reads its own words alone, its counter past its ranks', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const requests = descentRequests('test descent bound'),
    owner = {}
  // A copy of 32 ranks makes the ring's buffer; it lands, and the next copy, of 8, is taken into it.
  copy(requests, owner, device, [readout(device, 32, 1, 0), 32, 0])
  await tick()
  // Its kernel counted 20 requests past its 8 ranks, as it counts past a cap: 8 written, and the
  // buffer's words past the copy are the first copy's.
  const short = readout(device, 8, 5, 0)
  new Uint32Array((short as unknown as { data: Uint8Array }).data.buffer)[OUT_COUNT] = 20
  copy(requests, owner, device, [short, 8, 1])
  await tick()
  const landed = requests.landed(owner)!.result.requests
  assert.equal(landed.count, 8, 'its ranks bound what it reads')
  assert.equal(countedRequests(landed)[0]![0], 5, 'its own first request')
  requests.release(owner)
})

test('a readout that grows a few ranks is copied into the buffers the ring holds, none made again', async () => {
  const { device: fake, destroyed } = fakeDevice()
  const device = fake as unknown as GPUDevice
  const requests = descentRequests('test descent grain'),
    owner = {}
  for (let frame = 0; frame < 3; frame++)
    copy(requests, owner, device, [readout(device, 8, 1, 0), 8, frame])
  await tick()
  // The view streams a few finer pages: the readout holds a few ranks more.
  for (let frame = 3; frame < 6; frame++)
    copy(requests, owner, device, [readout(device, 12, 1, 0), 12, frame])
  await tick()
  assert.equal(destroyed.length, 0, 'no staging buffer made again for a few ranks')
  requests.release(owner)
})

test('at a compaction of the ranks the landed cut and the copies on their way are let go, the next copy read', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const requests = descentRequests('test descent compaction'),
    owner = {}
  copy(requests, owner, device, [readout(device, 8, 1, 0), 8, 0])
  await tick()
  assert.ok(requests.landed(owner), 'the first copy landed')
  // On its way as the ranks are compacted.
  copy(requests, owner, device, [readout(device, 8, 2, 0), 8, 1])
  requests.forget(owner)
  assert.equal(requests.landed(owner), undefined, 'the landed one let go')
  await tick()
  assert.equal(requests.landed(owner), undefined, 'the one on its way lands as none')
  copy(requests, owner, device, [readout(device, 8, 3, 0), 8, 2])
  await tick()
  assert.deepEqual(countedRequests(requests.landed(owner)!.result.requests), [[3], [1], [7]])
  requests.release(owner)
})
