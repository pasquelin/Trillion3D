// The device's answers counted from ask to settling, the engine hearing each as the device gave
// it, a rejection included; the bench waits until none is owed, and names a wait past its bound.
import test from 'node:test'
import assert from 'node:assert/strict'
import { countDeviceAnswers } from './deviceAnswers.ts'
import { settleDevice } from '../capture/settleDevice.ts'

/** A device's interfaces whose answers the test settles by hand. */
function standIn() {
  const settle: ((ok: boolean) => void)[] = []
  const ask = () =>
    new Promise((resolve, reject) =>
      settle.push((ok) => (ok ? resolve('mapped') : reject(new Error('lost')))),
    )
  class GPUBuffer {}
  Object.assign(GPUBuffer.prototype, { mapAsync: ask })
  class GPUDevice {}
  Object.assign(GPUDevice.prototype, {
    createComputePipelineAsync: ask,
    createRenderPipelineAsync: ask,
  })
  class GPUQueue {}
  Object.assign(GPUQueue.prototype, { onSubmittedWorkDone: ask })
  return { g: { GPUBuffer, GPUDevice, GPUQueue }, settle }
}

test('every ask of an answer is counted: both compiles, a map, the work done (#1598)', async () => {
  const { g, settle } = standIn()
  const answers = countDeviceAnswers(g)
  const asks = [
    [g.GPUDevice, 'createComputePipelineAsync'],
    [g.GPUDevice, 'createRenderPipelineAsync'],
    [g.GPUBuffer, 'mapAsync'],
    [g.GPUQueue, 'onSubmittedWorkDone'],
  ] as const
  const made = asks.map(([type, name]) =>
    (type.prototype as unknown as Record<string, () => Promise<unknown>>)[name](),
  )
  assert.deepEqual([answers.owed(), answers.asked()], [4, 4])
  for (const answer of settle) answer(true)
  await Promise.all(made)
  assert.deepEqual([answers.owed(), answers.asked()], [0, 4], 'asked stays: the asks ever made')
})

test('an answer is owed from its ask to its settling, and the engine hears it as given', async () => {
  const { g, settle } = standIn()
  const answers = countDeviceAnswers(g)
  const proto = g.GPUBuffer.prototype as unknown as { mapAsync(): Promise<unknown> }
  const device = g.GPUDevice.prototype as unknown as {
    createComputePipelineAsync(): Promise<unknown>
  }
  const mapped = proto.mapAsync()
  const compiled = device.createComputePipelineAsync()
  assert.equal(answers.owed(), 2)
  const waited = settleDevice(answers)
  settle[0](true)
  assert.equal(await mapped, 'mapped')
  settle[1](false)
  await assert.rejects(compiled, { message: 'lost' })
  await waited
  assert.equal(answers.owed(), 0)
})

test('a wait past its bound ends the play by name', async () => {
  await assert.rejects(settleDevice({ owed: () => 1 }, 5), {
    message: 'BENCH_DEVICE_ANSWERS: the device still owes 1 answers after 0.005 s',
  })
})

test('late programs: the engine hears a compile late, owed no more; a map is heard at once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { g, settle } = standIn()
  const answers = countDeviceAnswers(g, 400)
  const proto = g.GPUBuffer.prototype as unknown as { mapAsync(): Promise<unknown> }
  const device = g.GPUDevice.prototype as unknown as {
    createRenderPipelineAsync(descriptor: object): Promise<unknown>
  }
  const heard: string[] = []
  void device.createRenderPipelineAsync({ label: 'water' }).then(() => heard.push('program'))
  void proto.mapAsync().then(() => heard.push('map'))
  const turns = () => new Promise((done) => setImmediate(done))
  for (const answer of settle) answer(true)
  await turns()
  assert.deepEqual([heard, answers.owed()], [['map'], 0], 'no frame waits for the late one')
  assert.deepEqual(answers.programs.flying(), ['water'], 'in flight until the engine hears it')
  t.mock.timers.tick(399)
  await turns()
  assert.deepEqual(heard, ['map'])
  t.mock.timers.tick(1)
  await turns()
  assert.deepEqual(heard, ['map', 'program'])
  assert.deepEqual([answers.programs.flying(), answers.programs.landed()], [[], 1])
})

test('the programs in flight are named, a refused one landed too, a map none of them (#1710)', async () => {
  const { g, settle } = standIn()
  const { programs } = countDeviceAnswers(g)
  const device = g.GPUDevice.prototype as unknown as Record<string, (d: object) => Promise<unknown>>
  const compute = device.createComputePipelineAsync({ label: 'cull' })
  const render = device.createRenderPipelineAsync({ label: 'water' })
  void (g.GPUBuffer.prototype as unknown as { mapAsync(): Promise<unknown> }).mapAsync()
  assert.deepEqual([programs.flying(), programs.landed()], [['cull', 'water'], 0])
  settle[0](true)
  await compute
  assert.deepEqual([programs.flying(), programs.landed()], [['water'], 1])
  settle[1](false)
  await assert.rejects(render)
  assert.deepEqual([programs.flying(), programs.landed()], [[], 2])
})

test('the wait for the device counts from its last answer, and names the program that never lands', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 0
  t.mock.method(performance, 'now', () => now)
  let owed = 2
  const programs = { flying: () => ['water'], landed: () => 0 }
  const waited = settleDevice({ owed: () => owed, programs }, 100)
  const refused = assert.rejects(waited, {
    message:
      'BENCH_DEVICE_ANSWERS: the device still owes 1 answers after 0.1 s, programs compiling: 1 (water)',
  })
  const at = async (ms: number) => {
    now = ms
    t.mock.timers.tick(1)
    await new Promise((done) => setImmediate(done))
  }
  let ended = false
  void refused.then(() => (ended = true))
  owed = 1
  await at(90)
  await at(180)
  assert.equal(ended, false, 'an answer at 90 gave the next its whole time')
  await at(191)
  await refused
})
