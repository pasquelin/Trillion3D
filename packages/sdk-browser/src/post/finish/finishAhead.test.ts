// The compositions that finish the lit image are asked at prepare, the first image waiting for them
// (`askFinish`, held): it is drawn whole, never without its dither or vignette and then again. A frame
// entry — a lit program composed since — only starts them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { askFinish } from './frame.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

const LABEL = 'finishing compositions'

test('the finishing compositions hold the first image at prepare, and are only started by a frame entry', async () => {
  const gpu = gatedDevice()
  let land!: () => void,
    asked = 0
  const finishing = new Promise<void>((done) => (land = done))
  const rt = {
    gpu: { deferred: { finishCompile: () => (asked++, finishing) } },
    lights: { store: { unlit: false } },
    run: { diagnostic: 'beauty' },
    capture: { capturing: false },
    context: {},
    diag: { diagnosticFailure: () => undefined },
  } as unknown as WebgpuPagesRuntime
  askFinish(rt, gpu.device, false)
  assert.equal(asked, 1, 'a frame entry starts them')
  assert.equal(heldCompiles(gpu.device).includes(LABEL), false, 'no frame waits for them')
  askFinish(rt, gpu.device, true)
  assert.equal(heldCompiles(gpu.device).includes(LABEL), true, 'prepare waits for them')
  land()
  await finishing
  await turns(1)
  assert.equal(heldCompiles(gpu.device).includes(LABEL), false, 'landed, nothing waits')
})
