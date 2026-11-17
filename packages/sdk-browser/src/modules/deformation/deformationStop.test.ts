// A stop of the deformation module that lands while the stage's compute is being made leaves the
// session nothing: the compute given back as it lands, the session holding neither it nor its code,
// so the next start makes both again and draws its models deformed; the device lets go of the stage
// on every path of a stop, one asked ahead included. A start whose code was refused is asked again
// once the families' pause passed, its refusal no landing. A deformation made anew keeps the roots a class move parked at
// rest, as the one it replaces held them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { families } from '../../session/host/families.ts'
import { swapsLanded, swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { joinDeformation, prepareDeformationGrowth, restartUnderWay } from './growth.ts'
import { deformationAhead, remakeDeformation } from './prepare.ts'
import { deformationStages } from './stages.ts'
import { follow, joiningRoot, morphed, sessionOf, still } from './deformationSession.fixture.ts'

/** Some turns of the event loop: what the awaits under way take. */
const turns = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
}

/** `device`'s compute pipelines held until `land` is called: a compute made meanwhile waits. */
function holdPipelines(device: GPUDevice) {
  let land = () => {}
  const held = new Promise<void>((resolve) => (land = resolve))
  const make = device.createComputePipelineAsync.bind(device)
  device.createComputePipelineAsync = async (descriptor) => (await held, make(descriptor))
  return () => land()
}

test('a stop while a growth makes the compute leaves the session nothing; the start deforms again', async () => {
  const gpu = fakeDevice()
  await families.deformation.load()
  const gate = { drawn: true }
  const session = sessionOf(gpu.device, gate, [still()])
  const { rt } = session
  await session.prepared()
  const land = holdPipelines(gpu.device)
  const joining = joiningRoot()
  const growing = prepareDeformationGrowth(rt as never, gpu.device, [joining] as never, [])
  await turns()
  gate.drawn = false
  follow(rt)
  const destroyed = gpu.destroyed.length
  land()
  assert.equal(await growing, true)
  assert.deepEqual([rt.vis.deformationCode, rt.vis.deformationCompute], [undefined, undefined])
  assert.ok(gpu.destroyed.length > destroyed, 'the compute that landed is given back at once')
  assert.equal(deformationStages.known(gpu.device), undefined, 'and the stage it was made of')
  session.roots.push(joining)
  joinDeformation(rt as never, [joining] as never, 1)
  gate.drawn = true
  assert.equal(follow(rt), true)
  await swapsSettled(gpu.device)
  assert.equal(rt.vis.deformationCode, families.deformation.get(), 'its code loaded again')
  assert.ok(rt.vis.deformationCompute && joining.deformationOutputs?.[0], 'drawn deformed again')
  assert.deepEqual(session.failed, [])
})

test('a compute that lands after a stop no session heard lets go of its stage', async () => {
  const gpu = fakeDevice()
  await families.deformation.load()
  const gate = { drawn: true }
  const session = sessionOf(gpu.device, gate, [still()])
  await session.prepared()
  const land = holdPipelines(gpu.device)
  const joining = joiningRoot()
  const growing = prepareDeformationGrowth(session.rt as never, gpu.device, [joining] as never, [])
  await turns()
  gate.drawn = false
  land()
  await growing
  assert.equal(deformationStages.known(gpu.device), undefined)
})

test('a stage asked ahead is built only while the module runs, and goes with its stop', async (t) => {
  const gpu = fakeDevice()
  await families.deformation.load()
  const gate = { drawn: true }
  const session = sessionOf(gpu.device, gate, [still()])
  await session.prepared()
  const loads = t.mock.method(families.deformation, 'load')
  gate.drawn = false
  deformationAhead(session.rt as never, gpu.device, true)
  assert.equal(loads.mock.callCount(), 0, 'off: its code not even asked')
  gate.drawn = true
  deformationAhead(session.rt as never, gpu.device, true)
  gate.drawn = false
  await turns()
  assert.equal(deformationStages.known(gpu.device), undefined, 'stopped before the code came')
  gate.drawn = true
  deformationAhead(session.rt as never, gpu.device, true)
  await turns()
  assert.ok(deformationStages.known(gpu.device), 'built ahead')
  gate.drawn = false
  follow(session.rt)
  assert.equal(deformationStages.known(gpu.device), undefined, 'let go by the stop')
})

test('a growth under a session at rest, its start under way, makes no compute of its own', async (t) => {
  const gpu = fakeDevice()
  await families.deformation.load()
  const gate = { drawn: false }
  const session = sessionOf(gpu.device, gate, [still()])
  await session.prepared()
  gate.drawn = true
  const made = () => [gpu.computePipelines.length, gpu.buffers.length]
  const before = made()
  const loads = t.mock.method(families.deformation, 'load')
  const joining = joiningRoot()
  await prepareDeformationGrowth(session.rt as never, gpu.device, [joining] as never, [])
  assert.deepEqual(made(), before, 'no pipeline nor buffer made')
  assert.equal(loads.mock.callCount(), 0, 'its code not even asked: the restart takes the root')
  assert.deepEqual(
    [session.rt.vis.deformationCompute, deformationStages.known(gpu.device)],
    [undefined, undefined],
  )
})

test('a deforming source that joins a session left at rest with its module on deforms', async () => {
  const gpu = fakeDevice()
  const gate = { drawn: false }
  const session = sessionOf(gpu.device, gate, [still()])
  await session.prepared()
  // On, but at rest, no start under way: what a start whose code or compile was refused leaves.
  gate.drawn = true
  const joining = joiningRoot()
  session.roots.push(joining)
  joinDeformation(session.rt as never, [joining] as never, 1)
  await swapsSettled(gpu.device)
  assert.ok(joining.deformationOutputs?.[0], 'made again once its code arrived')
  assert.equal(session.deformation().still, false)
})

test('a growth switched off while its code comes builds nothing', async () => {
  const gpu = fakeDevice()
  const gate = { drawn: true }
  const session = sessionOf(gpu.device, gate, [still()])
  await session.prepared()
  const made = () => [gpu.computePipelines.length, gpu.buffers.length]
  const before = made()
  const joining = joiningRoot()
  const growing = prepareDeformationGrowth(session.rt as never, gpu.device, [joining] as never, [])
  gate.drawn = false
  await growing
  assert.deepEqual(made(), before)
})

test('a start whose code was refused once is asked again after the families’ pause, and deforms', async (t) => {
  const gpu = fakeDevice()
  const gate = { drawn: false }
  const session = sessionOf(gpu.device, gate, [morphed()])
  const { rt, roots } = session
  await session.prepared()
  // The code's first round refused — a network blip —, the next one served.
  const load = families.deformation.load
  let refusals = 1
  t.mock.method(families.deformation, 'load', () =>
    refusals-- > 0 ? Promise.reject(new Error('offline')) : load(),
  )
  t.mock.timers.enable({ apis: ['setTimeout'] })
  gate.drawn = true
  // What landed before the start taken, as an image entered takes it.
  swapsLanded(gpu.device)
  assert.equal(follow(rt), true, 'the start asks the code')
  await turns()
  assert.deepEqual(session.failed, ['deformation-unavailable'], 'the refusal said')
  assert.equal(rt.vis.deformationCompute, undefined, 'at rest meanwhile')
  // Was: the ledger followed the restart with its refusal handled, settled as landed, and a page's
  // read drew an image for nothing.
  assert.equal(swapsLanded(gpu.device), undefined, 'a refused start is no landing')
  // Was: left at rest, nothing asking again until the module's word moved.
  t.mock.timers.tick(RETRY_AFTER_CAP_MS)
  await turns()
  await swapsSettled(gpu.device)
  assert.ok(rt.vis.deformationCompute, 'asked again: the compute made')
  assert.ok(roots[0].deformationOutputs?.[0], 'its page deforms')
  assert.equal(session.deformation().still, false)
})

// What says a refused start — the host's diagnostic — may throw: the start is over, and asked again
// after the pause, before it is said. Before, both came after it, and a throw left the restart under
// way for good: no follow asked the deformation again.
test('a refused start is over and asked again before it is said', async (t) => {
  const gpu = fakeDevice()
  const gate = { drawn: false }
  const session = sessionOf(gpu.device, gate, [morphed()])
  const { rt } = session
  await session.prepared()
  const load = t.mock.method(families.deformation, 'load', () =>
    Promise.reject(new Error('offline')),
  )
  // The pause (`followAfterPause`) on the clock the test advances.
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const said: boolean[] = []
  const { diagnosticFailure } = rt.diag
  rt.diag.diagnosticFailure = (phase: string) => {
    said.push(restartUnderWay(rt as never))
    diagnosticFailure(phase)
  }
  gate.drawn = true
  assert.equal(follow(rt), true, 'the start asks the code')
  await turns()
  assert.deepEqual(said, [false], 'over when said')
  const asked = load.mock.callCount()
  t.mock.timers.tick(RETRY_AFTER_CAP_MS)
  await turns()
  assert.ok(load.mock.callCount() > asked, 'the pause passed, the deformation asked again')
})

test('a deformation made anew keeps the roots a class move parked at rest', async () => {
  const { device } = fakeDevice()
  const session = sessionOf(device, { drawn: true }, [morphed(), morphed()])
  for (const root of session.roots) root.deformation = { joints: [], targets: [1] }
  await session.prepared()
  const frame = () => (session.rt.vis.deformation as { frame: { deforming: number } }).frame
  assert.equal(frame().deforming, 2, 'both roots deform')
  session.roots[0].retired = true
  remakeDeformation(session.rt as never, false)
  assert.equal(frame().deforming, 1, 'the parked one rests')
})
