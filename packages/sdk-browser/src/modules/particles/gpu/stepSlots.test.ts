// The image's step slots (`stepSlots.ts`): a set's entries are read as one `array<Step>` from its
// first slot (`stepWgsl.ts`), and the proofs read them so (`lastEntries`): a slot holds one `Step`
// exactly, whatever alignment the device asks of a dynamic offset.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { STEP } from './stepLayout.ts'
import { createStepSlots } from './stepSlots.ts'

test('a step slot holds one Step: its stride the array’s, whatever the offsets’ alignment', () => {
  for (const minUniformBufferOffsetAlignment of [64, 256]) {
    const { device } = fakeDevice({ limits: { minUniformBufferOffsetAlignment } })
    const slots = createStepSlots(device)
    assert.equal(slots.base(1), STEP.words, `aligned to ${minUniformBufferOffsetAlignment}`)
  }
})
