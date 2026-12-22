// The compiles in flight on a device and whether its frames wait for each: a compile the frames wait for holds them, a prepared one does not.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  askedWhileLoading,
  firstImageShown,
  followLanding,
  heldCompiles,
  imageEntered,
  lastProgramAsked,
  noteFirstImage,
  pipelineLabel,
  pipelinesCompiling,
  pipelinesSettled,
  programsAsked,
  swapsLanded,
  swapsSettled,
  track,
  trackOutcome,
} from './compileLedger.ts'
import { claimGpuDevice } from '../../gpu/core/deviceOwners.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { sessionHandle } from '../../gpu/core/sessionHandle.ts'
import { NO_GATE } from './gatedDevice.fixture.ts'
import { microtaskTurns, turns } from '../../../../../tests/kit/turns.ts'

const deferred = () => {
  let settle!: () => void
  const promise = new Promise<void>((resolve) => (settle = resolve))
  return { promise, settle }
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
  await microtaskTurns(3)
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
  await microtaskTurns(3)
  assert.equal(pipelinesCompiling(device), false)
})

test('a landing followed tells its gate once, however often it is followed; a refused compile tells nothing, nor one compiled', async () => {
  const causes: number[] = []
  const gate = { resourcesChanged: (cause: number) => void causes.push(cause) }
  const device = {} as GPUDevice
  const landing = deferred()
  const compiling = { pending: true, prepare: () => landing.promise }
  followLanding(device, compiling, gate, 7)
  followLanding(device, compiling, gate, 7)
  assert.deepEqual(causes, [], 'told nothing while it compiles')
  landing.settle()
  await microtaskTurns(3)
  assert.deepEqual(causes, [7], 'told once as it lands')
  const refused = { pending: true, prepare: () => Promise.reject(new Error('refused')) }
  followLanding(device, refused, gate, 8)
  followLanding(device, { pending: false, prepare: () => Promise.resolve() }, gate, 9)
  await microtaskTurns(3)
  assert.deepEqual(causes, [7], 'the image stays as it was drawn')
})

test('a program swapped in is waited for by a page’s read until it lands, by no frame; one started ahead by neither', async () => {
  const device = {} as GPUDevice
  const ahead = deferred(),
    swapped = deferred()
  track(device, ahead.promise, false, 'ahead')
  assert.equal(swapsSettled(device), undefined, 'a program started ahead: no read waits for it')
  followLanding(
    device,
    { pending: true, label: 'swap', prepare: () => swapped.promise },
    NO_GATE,
    1,
  )
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.equal(pipelinesSettled(device, true), undefined)
  let read = false
  void swapsSettled(device)?.then(() => void (read = true))
  assert.ok(swapsSettled(device), 'a page’s read waits for it')
  ahead.settle()
  await turns(1)
  assert.equal(read, false, 'not ended by the program started ahead')
  swapped.settle()
  await turns(1)
  assert.equal(read, true, 'ended as it lands')
  assert.equal(swapsSettled(device), undefined)
  // Swapped in from a compile the ledger holds already: raised, not counted twice.
  const known = deferred()
  track(device, known.promise, false, 'known')
  const asked = programsAsked(device)
  followLanding(device, { pending: true, prepare: () => known.promise }, NO_GATE, 1)
  assert.equal(programsAsked(device), asked, 'the same compile')
  assert.ok(swapsSettled(device))
  known.settle()
  await turns(1)
  assert.equal(swapsSettled(device), undefined)
})

test('a program swapped in that lands before a barrier reads the ledger has the barrier draw again, once, unless an image was entered since; one started ahead or refused never does', async () => {
  const device = {} as GPUDevice
  const swapped = deferred()
  followLanding(
    device,
    { pending: true, label: 'swap', prepare: () => swapped.promise },
    NO_GATE,
    1,
  )
  assert.equal(swapsLanded(device), undefined, 'in flight: the read waits for it (swapsSettled)')
  swapped.settle()
  await turns(1)
  assert.equal(swapsSettled(device), undefined, 'out of the ledger: no wait is left')
  assert.ok(swapsLanded(device), 'landed after the last image: the barrier draws again')
  assert.equal(swapsLanded(device), undefined, 'told once')
  const drawn = deferred()
  followLanding(device, { pending: true, label: 'drawn', prepare: () => drawn.promise }, NO_GATE, 1)
  drawn.settle()
  await turns(1)
  imageEntered(device)
  assert.equal(swapsLanded(device), undefined, 'an image entered since draws it')
  const ahead = deferred()
  track(device, ahead.promise, false, 'ahead')
  ahead.settle()
  await turns(1)
  assert.equal(swapsLanded(device), undefined, 'a program started ahead: no image owed')
  const refused = Promise.reject(new Error('refused'))
  followLanding(device, { pending: true, label: 'refused', prepare: () => refused }, NO_GATE, 1)
  await turns(1)
  assert.equal(swapsLanded(device), undefined, 'a refused compile changes no image')
})

test('a program swapped in through a follow of its own — a promise made at each follow, over compiles asked as they started — counts no ask, and the last asked stays the program’s', async () => {
  const device = {} as GPUDevice
  const own = deferred()
  track(device, own.promise, false, 'BLEND program')
  const asked = programsAsked(device)
  const prepare = async () => void (await own.promise)
  followLanding(device, { pending: true, label: 'blend lit program', prepare }, NO_GATE, 1)
  assert.equal(programsAsked(device), asked, 'one program, counted once, as it was asked')
  assert.equal(lastProgramAsked(device), 'BLEND program', 'named as the program, not its follow')
  assert.ok(swapsSettled(device), 'a page’s read waits for it')
  own.settle()
  await turns(1)
  assert.equal(swapsSettled(device), undefined)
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

test("a wait on the device, and its trace, take in what its sessions compile under their handles; the device's frames wait for none of it", async () => {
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
  // A trace on the device — a test or a page that holds it, not the handle — names what holds its
  // sessions' frames while they are held: never blind to a session's compile.
  assert.deepEqual(heldCompiles(device), ['lit program'], "the device names its sessions' held")
  asked.settle()
  await microtaskTurns(3)
  assert.equal(pipelinesSettled(device, true), undefined, 'none the frames wait for is left')
  assert.deepEqual(heldCompiles(device), [], 'landed: none named')
  assert.ok(pipelinesSettled(device), 'the prepared one compiles still')
  prepared.settle()
  await microtaskTurns(3)
  assert.equal(pipelinesSettled(device), undefined, 'all landed')
  assert.equal(pipelinesSettled(session), undefined)
})

test('a compile the device and a session behind it both wait for is named once in the trace on the device', async () => {
  const device = {} as GPUDevice
  const { device: session } = sessionHandle(device, '@t3d:1')
  const compile = deferred()
  track(session, compile.promise, true, 'session program')
  track(device, compile.promise, true, 'page program')
  assert.deepEqual(heldCompiles(device), ['page program'], "the device's own name, once")
  compile.settle()
  await microtaskTurns(3)
  assert.deepEqual(heldCompiles(device), [])
})

// One rule for a compile whose outcome its caller handles (`trackOutcome`): the ledger follows the
// compile itself, so a refusal is no landing, and what the caller's landing throws is its refusal,
// never an unhandled rejection. Before, two passes wrote it each, and dropped the promise their
// outcome derived: a throw in the taking was unhandled.
test('a compile tracked with its outcome apart: a refusal is no landing, a throw in the landing is refused', async () => {
  const { device } = fakeDevice()
  const refusals: unknown[] = []
  const refuse = (error: unknown) => void refusals.push(error)
  let reject = (_error: unknown) => {}
  const refused = new Promise<number>((_resolve, fail) => (reject = fail))
  trackOutcome(device, refused, 'swapped', 'refused', () => assert.fail('never landed'), refuse)
  const waited = swapsSettled(device)
  reject(new Error('refused'))
  await waited
  assert.equal(refusals.length, 1, 'the refusal heard, before the read went on')
  assert.equal(swapsLanded(device), undefined, 'no landing: no image owed')
  const thrown = new Error('taking threw')
  trackOutcome(
    device,
    Promise.resolve(2),
    'swapped',
    'landed',
    () => {
      throw thrown
    },
    refuse,
  )
  await swapsSettled(device)
  assert.deepEqual(refusals.slice(1), [thrown], 'the throw handed to the refusal, caught')
  assert.ok(swapsLanded(device), 'the compile itself landed')
})

// A list's outcome is its end, refusals included; each compile of it is followed itself. Before, each
// caller paired the outcome with its own track by hand, and a list built with a compiled stage's ask
// — a compile that lands at once — was entered as a landing.
test('a list tracked with its outcome apart: its end told once each settled, every compile refused no landing', async () => {
  const { device } = fakeDevice()
  noteFirstImage(device)
  const fails: ((error: unknown) => void)[] = []
  const compiles = [0, 1].map(() => new Promise<void>((_resolve, fail) => void fails.push(fail)))
  let ended = 0
  trackOutcome(
    device,
    compiles,
    'whileLoading',
    'list',
    () => void ended++,
    (error: unknown) => assert.fail(String(error)),
  )
  const waited = swapsSettled(device)
  assert.ok(waited, 'each compile in the ledger as a program swapped in')
  for (const fail of fails) fail(new Error('refused'))
  await waited
  await Promise.resolve()
  assert.equal(ended, 1, 'its end told once')
  assert.equal(swapsLanded(device), undefined, 'every one refused: no image owed')
  assert.equal(pipelinesCompiling(device), false, 'no frame held: the first image shown')
})

test('a compile is named by its label, its module’s, else its entry point: no hold is unnamed', () => {
  const compute = { module: {}, entryPoint: 'reduceLevel' }
  assert.equal(pipelineLabel({ compute }), 'reduceLevel')
  assert.equal(pipelineLabel({ compute: { ...compute, module: { label: 'mips' } } }), 'mips')
  assert.equal(pipelineLabel({ label: 'own', compute }), 'own')
  const vertex = { module: {}, entryPoint: 'vs' }
  assert.equal(pipelineLabel({ vertex, fragment: { module: {}, entryPoint: 'fs' } }), 'fs')
})
