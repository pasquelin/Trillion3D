// The compiles in flight on a device and whether its frames wait for each: a compile the frames wait for holds them, a prepared one does not.
import test from 'node:test'
import assert from 'node:assert/strict'
import { heldCompiles, pipelinesCompiling, pipelinesSettled, track } from './compileLedger.ts'
import { sessionHandle } from '../../gpu/core/sessionHandle.ts'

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

test("a wait on the device takes in what its sessions compile under their handles; the device's frames wait for none of it", async () => {
  // A page holds the device, a session draws through its handle (`sessionHandle`): a proof that waits on the device before it draws
  // (`compiledFrame`) must see the session's compiles.
  const device = {} as GPUDevice
  const { device: session } = sessionHandle(device, '@t3d:1')
  const prepared = deferred(),
    asked = deferred()
  track(session, prepared.promise, false, 'probes')
  track(session, asked.promise, true, 'lit program')
  assert.ok(pipelinesSettled(device), "the device's wait sees the session's compiles")
  assert.ok(pipelinesSettled(device, true), 'and those its frames wait for')
  assert.equal(pipelinesCompiling(device), false, "no frame of the device's own waits for them")
  assert.deepEqual(heldCompiles(session), ['lit program'], 'the session names its own')
  asked.settle()
  await turns()
  assert.equal(pipelinesSettled(device, true), undefined, 'none the frames wait for is left')
  assert.ok(pipelinesSettled(device), 'the prepared one compiles still')
  prepared.settle()
  await turns()
  assert.equal(pipelinesSettled(device), undefined, 'all landed')
  assert.equal(pipelinesSettled(session), undefined)
})
