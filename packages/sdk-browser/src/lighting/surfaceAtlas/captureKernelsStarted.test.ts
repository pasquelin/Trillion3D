// The surface atlas serves the bounce and the traced reflections, which no image waits for (#1677):
// its capture's kernels are started, never asked, before the session's first image too. No frame is
// held on them, a page's read waits for them (`swapsSettled`), and their landing tells the frame gate,
// so the view is drawn again with the pages they capture.
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice, tellingGate } from '../deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling, swapsSettled } from '../deferred/compileLedger.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { createCaptureKernels } from './copy.ts'

for (const compressed of [false, true])
  test(`the capture's kernels of ${compressed ? 'a compressed' : 'a plain'} atlas hold no image, the first one included: started, a page's read waits for them, their landing tells the gate`, async () => {
    const { device, land } = gatedDevice()
    const kernels = createCaptureKernels(device, compressed, WORD_LIGHT_FORMAT)
    const gate = tellingGate()
    assert.equal(kernels.started(gate), false, 'compiling')
    assert.equal(
      pipelinesCompiling(device),
      false,
      'no image waits for them, before the first image too',
    )
    assert.ok(swapsSettled(device), 'a page’s read waits for them')
    await land()
    assert.equal(kernels.started(gate), true, 'landed')
    assert.ok(gate.told.length > 0, 'their landing draws the view again')
  })
