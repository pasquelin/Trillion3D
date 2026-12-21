// The capture's bins compiled off the frame (`shadeBinsAhead`): bins that land after their shading
// was disposed, as an atlas remade or refused by the budget while they compiled, are disposed then.
// Mutant: the landing ignores `disposed`, red: the late bins' buffers stay held on the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shadeBinsAhead } from './shade.ts'

const device = {} as GPUDevice

test('bins that land after the shading is disposed are disposed as they land, and never kept', async () => {
  let land!: (bins: { dispose(): void }) => void
  let disposed = 0
  const made = shadeBinsAhead(device, () => new Promise((resolve) => (land = resolve)))
  made.disposed = true
  land({ dispose: () => void disposed++ })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(disposed, 1, 'the late bins disposed')
  assert.equal(made.bins, undefined, 'none kept')
})

test('bins that land while the shading lives are kept, not disposed', async () => {
  let disposed = 0
  const made = shadeBinsAhead(device, async () => ({ dispose: () => void disposed++ }))
  await new Promise((resolve) => setImmediate(resolve))
  assert.ok(made.bins, 'kept')
  assert.equal(disposed, 0)
})
