// What the screen-space traces keep of a view is asked at every image that traces: an image of the
// size, the indirect light's ratio and the stencil held compares them by number and returns what is
// held, nothing made — no key written as text —, and one of another size makes it again; measured
// as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { heldFor } from './stage.ts'

test('an image of the size and plan held asks what the traces keep without making anything', () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const rt = { gpu: {} } as unknown as WebgpuPagesRuntime
  const plan = { stencil: false } as Parameters<typeof heldFor>[4]
  const kept = heldFor(rt, device, 64, 32, plan)
  let same = 0
  const image = () => void (heldFor(rt, device, 64, 32, plan) === kept && same++)
  const bytes = grown(image, [image]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
  assert.ok(same > 0, 'what was held returned')
  assert.notEqual(heldFor(rt, device, 128, 32, plan), kept, 'another size: made again')
})
