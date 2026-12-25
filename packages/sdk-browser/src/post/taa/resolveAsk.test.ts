// The history updates of the temporal pass — the display's size writes the half-size image, a larger history's resolve writes it — are both compiled with the pass: the history
// made later compiles nothing new.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createTaaResolves } from './resolve.ts'
import { taaExecutionOf } from './waveOps.ts'
import { gatedDevice, tellingGate } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

test('both updates are asked with the pass: asking them again when the history is made compiles nothing', async () => {
  const gpu = fakeDevice()
  const device = gpu.device as GPUDevice
  const made: string[] = []
  const compute = device.createComputePipeline.bind(device)
  device.createComputePipeline = (d) => (made.push(d.label ?? ''), compute(d))
  const createAsync = device.createComputePipelineAsync.bind(device)
  device.createComputePipelineAsync = async (d) => (made.push(d.label ?? ''), createAsync(d))
  const resolves = await createTaaResolves(device, taaExecutionOf(device, false, 0, false), false)
  await turns(1)
  const updates = () => made.filter((label) => label.startsWith('TAA_UPDATE'))
  assert.ok(updates().length >= 2, 'the update with the half-size image and the one without')
  const before = updates().length
  resolves.ask(true)
  resolves.ask(false)
  await turns(1)
  assert.equal(updates().length, before, 'the history made later compiles nothing new')
})

/** The updates of a device that refuses the programs whose label holds `refused`, their pass prepared, and its image's gate. */
async function refusing(refused?: string) {
  const { device, land } = gatedDevice()
  const create = device.createComputePipelineAsync.bind(device)
  device.createComputePipelineAsync = (d) =>
    refused && d.label?.includes(refused) ? Promise.reject(new Error('refused')) : create(d)
  const run = taaExecutionOf(device, false, 0, false)
  const made = createTaaResolves(device, run, false)
  for (let i = 0; i < 5; i++) await land()
  return { resolves: await made, run, land, gate: tellingGate() }
}

test('the update that takes the water’s samples where they were read tells the image’s gate once it is compiled: a view that stands is drawn again', async () => {
  const { resolves, run, land, gate } = await refusing()
  assert.equal(resolves.placedOf(false, false, run, gate), undefined, 'it compiles')
  assert.equal(resolves.placedOf(false, false, run, gate), undefined)
  assert.equal(gate.told.length, 0)
  await land()
  await turns(3)
  assert.equal(gate.told.length, 1, 'told once')
  assert.ok(resolves.placedOf(false, false, run, gate)?.placed)
})

test('a view that stands asks the pass’s own placed update once an execution’s is refused, and is drawn again with it', async () => {
  const { resolves, land, gate } = await refusing('other')
  const other = {
    ...taaExecutionOf({ features: new Set() } as unknown as GPUDevice, false, 0, false),
    key: 'other',
  }
  // One image asks, and none after it.
  assert.equal(resolves.placedOf(false, false, other, gate), undefined)
  for (let i = 0; i < 4; i++) {
    await land()
    await turns(3)
  }
  assert.equal(gate.told.length, 1)
  assert.ok(resolves.placedOf(false, false, other, gate)?.placed)
})

test('where the device refuses the placed update of an execution, the pass’s own is taken', async () => {
  const { resolves, land, gate } = await refusing('other')
  const other = {
    ...taaExecutionOf({ features: new Set() } as unknown as GPUDevice, false, 0, false),
    key: 'other',
  }
  for (let i = 0; i < 4; i++) {
    resolves.placedOf(false, false, other, gate)
    await land()
    await turns(3)
  }
  assert.ok(resolves.placedOf(false, false, other, gate)?.placed)
})

test('a view that stands is drawn again at the refusal where the pass’s own placed update is compiled already', async () => {
  const { resolves, run, land, gate } = await refusing('other')
  const other = { ...run, key: 'other' }
  resolves.placedOf(false, false, run, gate)
  await land()
  await turns(3)
  const told = gate.told.length
  assert.ok(resolves.placedOf(false, false, run, gate)?.placed)
  // A setting changes the execution: one image asks its update, which the device refuses.
  resolves.placedOf(false, false, other, gate)
  await turns(3)
  assert.equal(gate.told.length, told + 1)
  assert.ok(resolves.placedOf(false, false, other, gate)?.placed)
})
