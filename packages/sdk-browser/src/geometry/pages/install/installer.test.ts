// The batches of the install passes as a session sees them: pages that land together make one pass
// and one write of their bytes, and nothing the session submits overtakes a page staged. The passes
// are swapped in: the session's first image waits for them; after it no frame does, a page's load
// and a page's read do, and no page is staged before they can write it.
import { dispatched, nextTask, stagedWrites } from './installer.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  writtenBytes,
  type FakeBuffer,
} from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { deviceOwner } from '../../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { claimGpuDevice } from '../../../gpu/core/deviceOwners.ts'
import { gateCompiles } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
} from '../../../lighting/deferred/compileLedger.ts'
import { encodePage } from '../../codec/encodePage.fixture.ts'
import { residentGeometryPage } from '../../codec/geometryPage.ts'
import { createGpuPageCache, type GpuPageCache } from '../pool/pages.ts'
import { stepUntil } from '../../../../../../tests/kit/turns.ts'

/** A page on disk of one triangle, its corner at `x`. */
const triangle = (x: number) =>
  encodePage(
    [0, 1, 2],
    { POSITION: { itemSize: 3, array: new Float32Array([x, 0, 0, x + 1, 0, 0, x, 1, 0]) } },
    0,
  ).data
const PAGE = triangle(0),
  OTHER = triangle(8),
  RESIDENT = residentGeometryPage(PAGE)
/** A slot that takes either page, on disk or resident. */
const SLOT = 1024

/** The pool of `slots` slots of the session `device` is, every address reading `PAGE`. */
const poolOn = (device: GPUDevice, slots = 8) =>
  createGpuPageCache(device, { read: async () => PAGE }, { pageBytes: SLOT, slots })

/** A session on a device that runs its work when it is submitted, as a GPU does, and its pool,
 *  whose passes are compiled. */
async function session(slots = 8) {
  const gpu = fakeDevice({ deferred: true })
  const claim = claimGpuDevice(gpu.device, deviceOwner())
  const cache = poolOn(claim.device, slots)
  await cache.prepare()
  return { gpu, claim, cache, queue: claim.device.queue }
}

/** A reader submitted now on `device`: what its copy finds at the head of `cache`'s slot `slot`. */
function submittedRead(device: GPUDevice, cache: GpuPageCache, slot = 0) {
  const read = device.createBuffer({ size: RESIDENT.byteLength, usage: GPUBufferUsage.COPY_DST })
  const encoder = device.createCommandEncoder()
  encoder.copyBufferToBuffer(cache.buffer, slot * SLOT, read, 0, RESIDENT.byteLength)
  device.queue.submit([encoder.finish()])
  return (read as unknown as FakeBuffer).data
}

test('pages arriving through a serial chain of awaits make one pass and one write of their bytes', async () => {
  const { gpu, cache } = await session()
  const keys = ['a', 'b', 'c', 'd']
  await Promise.all(keys.map((key) => cache.load(key)))
  assert.deepEqual(dispatched(gpu), [], 'the batch stays open across the microtasks of its task')
  await nextTask()
  assert.deepEqual(dispatched(gpu), [keys.length], 'the next task closes it')
  assert.equal(gpu.computePasses.length, 1)
  assert.equal(gpu.submits.length, 1)
  const [staged, ...others] = stagedWrites(gpu)
  assert.deepEqual(others, [], 'one write of page bytes a batch')
  assert.deepEqual(
    [...writtenBytes(staged)],
    keys.flatMap(() => [...PAGE]),
    'the pages one after the other from its start',
  )
  const pool = (cache.buffer as unknown as FakeBuffer).data
  keys.forEach((key, slot) => {
    const at = cache.get(key)!.offset
    assert.equal(at, slot * SLOT)
    assert.deepEqual(pool.slice(at, at + RESIDENT.byteLength), RESIDENT, `${key} installed`)
  })
  await nextTask()
  assert.equal(gpu.submits.length, 1, 'the task scheduled finds nothing more to send')
})

test('a submit made after a page is staged finds it installed: page first, reader after', async () => {
  const { gpu, claim, cache } = await session()
  await cache.load('a')
  assert.equal(gpu.submits.length, 0, 'still staged')
  assert.deepEqual(submittedRead(claim.device, cache), RESIDENT)
  assert.deepEqual(dispatched(gpu), [1])
  assert.equal(gpu.submits.length, 2, "the install's, then the reader's")
  assert.ok(stagedWrites(gpu)[0].seq < gpu.submits[0], 'the bytes before the pass')
  submittedRead(claim.device, cache)
  await nextTask()
  assert.equal(gpu.submits.length, 3, 'nothing staged: a submit sends nothing more')
  assert.deepEqual(dispatched(gpu), [1])
})

test('a wait on the queue answers for a page staged before it', async () => {
  const { gpu, claim, cache, queue } = await session()
  await cache.load('a')
  assert.equal(gpu.submits.length, 0, 'still staged')
  const answered = gpu.device.queue.onSubmittedWorkDone.bind(gpu.device.queue)
  let submitsBefore = -1
  gpu.device.queue.onSubmittedWorkDone = () => {
    submitsBefore = gpu.submits.length
    return answered()
  }
  await queue.onSubmittedWorkDone()
  assert.equal(submitsBefore, 1, 'its install on the queue before the wait')
  assert.deepEqual(dispatched(gpu), [1])
  assert.equal(gpu.fences(), 1)
  assert.deepEqual(submittedRead(claim.device, cache), RESIDENT)
})

test("the passes compiling after the session's first image hold no frame: a page's load and a page's read wait for them, and the page goes once they land", async () => {
  const gpu = fakeDevice({ deferred: true })
  const { land } = gateCompiles(gpu.device)
  const claim = claimGpuDevice(gpu.device, deviceOwner())
  noteFirstImage(claim.device)
  const cache = poolOn(claim.device)
  let loaded = false
  const loading = cache.load('a').then(() => void (loaded = true))
  await stepUntil(() => swapsSettled(claim.device), 20, nextTask)
  assert.ok(swapsSettled(claim.device), "a page's read waits for them")
  assert.equal(pipelinesCompiling(claim.device), false, 'no frame waits for them')
  await nextTask()
  assert.equal(loaded, false, 'the page waits for them: none taken as resident unwritten')
  assert.deepEqual(stagedWrites(gpu), [], 'nothing staged')
  await land()
  await loading
  assert.deepEqual(submittedRead(claim.device, cache), RESIDENT, 'installed, ahead of the reader')
  assert.deepEqual(dispatched(gpu), [1])
  assert.equal(swapsSettled(claim.device), undefined, 'nothing left for a read to wait for')
})

test("the session's first image waits for the install passes", async () => {
  const gpu = fakeDevice({ deferred: true })
  const { land } = gateCompiles(gpu.device)
  const claim = claimGpuDevice(gpu.device, deviceOwner())
  const cache = poolOn(claim.device)
  await stepUntil(() => pipelinesCompiling(claim.device), 20, nextTask)
  assert.equal(pipelinesCompiling(claim.device), true, 'the frames wait for them')
  await land()
  await cache.prepare()
  assert.equal(pipelinesCompiling(claim.device), false)
})

test('a released session sends nothing, and its task finds nothing to do', async () => {
  const { gpu, claim, cache } = await session()
  await cache.load('a')
  claim.release()
  await claim.device.queue.onSubmittedWorkDone()
  claim.device.queue.submit([])
  await nextTask()
  assert.deepEqual(dispatched(gpu), [])
  assert.deepEqual(stagedWrites(gpu), [])
  assert.equal(gpu.submits.length, 0)
})

test('a disposed pool drops the pages it staged: neither its task nor a submit sends them', async () => {
  const { gpu, cache, queue } = await session()
  await cache.load('a')
  await cache.dispose()
  queue.submit([])
  await nextTask()
  assert.deepEqual(dispatched(gpu), [])
  assert.deepEqual(stagedWrites(gpu), [])
  assert.equal(gpu.submits.length, 1, 'the submit alone')
})

test('two pools of one session both go before a reader of either', async () => {
  const { gpu, claim, cache } = await session()
  const second = poolOn(claim.device)
  await second.prepare()
  await Promise.all([cache.load('a'), second.load('a'), cache.load('b'), second.load('b')])
  assert.deepEqual(submittedRead(claim.device, second, 1), RESIDENT)
  assert.deepEqual(submittedRead(claim.device, cache, 1), RESIDENT)
  assert.deepEqual(dispatched(gpu), [2, 2])
  assert.equal(gpu.submits.length, 4)
})

test('a device that is no session has no door: the page goes with its turn of microtasks', async () => {
  const gpu = fakeDevice({ deferred: true })
  const cache = poolOn(gpu.device)
  await cache.prepare()
  await cache.load('a')
  await Promise.resolve()
  assert.deepEqual(
    dispatched(gpu),
    [1],
    'installed before anything the host submits after its load',
  )
})

test('a page given up leaves before the page that takes its slot, staged in the same task', async () => {
  const gpu = fakeDevice({ deferred: true })
  const claim = claimGpuDevice(gpu.device, deviceOwner())
  const pages = new Map([
    ['first', PAGE],
    ['second', OTHER],
  ])
  const cache = createGpuPageCache(
    claim.device,
    { read: async (key) => pages.get(key)! },
    { pageBytes: SLOT, slots: 1 },
  )
  await cache.prepare()
  await Promise.all([
    cache.load('first'),
    cache.load('second', undefined, false, undefined, 'first'),
  ])
  assert.deepEqual(dispatched(gpu), [1], 'the first gone as the second takes its slot')
  await nextTask()
  assert.deepEqual(dispatched(gpu), [1, 1])
  const installed = residentGeometryPage(OTHER)
  assert.deepEqual(
    (cache.buffer as unknown as FakeBuffer).data.slice(0, installed.byteLength),
    installed,
  )
})

test('a resize installs the pages staged into the pool it copies', async () => {
  const { gpu, cache } = await session(2)
  const load = cache.load('a')
  await cache.resize(4)
  await load
  assert.deepEqual(dispatched(gpu), [1])
  assert.equal(gpu.submits.length, 2, 'the install, then the copy')
  const { offset } = cache.get('a')!
  assert.deepEqual(
    (cache.buffer as unknown as FakeBuffer).data.slice(offset, offset + RESIDENT.byteLength),
    RESIDENT,
  )
})
