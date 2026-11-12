// The compiles in flight on a device and whether its frames wait for each: a compile the frames wait for holds them, a prepared one does not.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  askedWhileLoading,
  firstImageShown,
  followLanding,
  heldCompiles,
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
  track,
} from './compileLedger.ts'
import { claimGpuDevice } from '../../gpu/core/deviceOwners.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

const deferred = () => {
  let settle!: () => void
  const promise = new Promise<void>((resolve) => (settle = resolve))
  return { promise, settle }
}
const turns = async () => {
  for (let i = 0; i < 3; i++) await Promise.resolve()
}

test('a compile the frames wait for holds them and is named; one prepared beside them does not, but a barrier waits for it', async () => {
  const device = {} as GPUDevice
  const prepared = deferred(),
    asked = deferred()
  track(device, prepared.promise, false)
  assert.equal(pipelinesCompiling(device), false, 'prepared: no frame waits')
  assert.equal(pipelinesSettled(device, true), undefined, 'the frames wait for nothing')
  assert.ok(pipelinesSettled(device), "a capture's barrier waits for every compile")
  track(device, asked.promise, true, 'pass')
  assert.equal(pipelinesCompiling(device), true)
  assert.deepEqual(heldCompiles(device), ['pass'], 'named, the prepared one not among them')
  track(device, prepared.promise, true, 'now needed')
  // In the order the ledger first saw them: the prepared one came first.
  assert.deepEqual(
    heldCompiles(device),
    ['now needed', 'pass'],
    'a prepared compile a frame came to need holds it',
  )
  asked.settle()
  prepared.settle()
  await turns()
  assert.equal(pipelinesCompiling(device), false)
  assert.deepEqual(heldCompiles(device), [])
  assert.equal(pipelinesSettled(device), undefined)
})

test('a compile asked again as a wait it already is adds nothing; a weaker ask does not take the wait back', async () => {
  const device = {} as GPUDevice
  const compile = deferred()
  track(device, compile.promise, true, 'once')
  track(device, compile.promise, true, 'twice')
  track(device, compile.promise, false)
  assert.deepEqual(heldCompiles(device), ['once'])
  compile.settle()
  await turns()
  assert.equal(pipelinesCompiling(device), false)
})

test('a landing followed tells its gate once, however often it is followed; a refused compile tells nothing, nor one compiled', async () => {
  const causes: number[] = []
  const gate = { resourcesChanged: (cause: number) => void causes.push(cause) }
  const landing = deferred()
  const compiling = { pending: true, prepare: () => landing.promise }
  followLanding(compiling, gate, 7)
  followLanding(compiling, gate, 7)
  assert.deepEqual(causes, [], 'told nothing while it compiles')
  landing.settle()
  await turns()
  assert.deepEqual(causes, [7], 'told once as it lands')
  followLanding({ pending: true, prepare: () => Promise.reject(new Error('refused')) }, gate, 8)
  followLanding({ pending: false, prepare: () => Promise.resolve() }, gate, 9)
  await turns()
  assert.deepEqual(causes, [7], 'the image stays as it was drawn')
})

test('two worlds on one device each keep their first image: a world opened after the first one showed its own still waits for what it asks', () => {
  const { device } = fakeDevice()
  const owner = { error() {}, closedError() {}, unownedError() {}, lost() {} }
  const first = claimGpuDevice(device, owner),
    second = claimGpuDevice(device, owner)
  try {
    noteFirstImage(first.device)
    assert.deepEqual([firstImageShown(first.device), firstImageShown(second.device)], [true, false])
    const asked: string[] = []
    const pipeline = { ask: () => asked.push('ask'), start: () => asked.push('start') }
    assert.equal(askedWhileLoading(second.device, pipeline), false)
    assert.equal(askedWhileLoading(first.device, pipeline), true)
    assert.deepEqual(asked, ['ask', 'start'], 'the second world’s first image waits for it')
  } finally {
    first.release()
    second.release()
  }
})
