// The device's answers counted from ask to settling, the engine hearing each as the device gave
// it, a rejection included; the bench waits until none is owed, and names a wait past its bound.
import test from 'node:test'
import assert from 'node:assert/strict'
import { countDeviceAnswers, settleDevice } from './deviceAnswers.ts'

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
  Object.assign(GPUDevice.prototype, { createComputePipelineAsync: ask })
  return { g: { GPUBuffer, GPUDevice }, settle }
}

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
