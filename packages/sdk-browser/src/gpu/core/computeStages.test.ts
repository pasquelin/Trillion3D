// Compute stages started together (`startedComputeStages`) are swapped in as one set (`swapped`):
// the session's first image waits for them; after it, no frame does, a page's read does
// (`swapsSettled`), and their landing tells the frame gate once, so a view at rest is drawn again
// with them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice, tellingGate } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { noteFirstImage, pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { firstImageWaits, swappedAfterFirstImage } from '../../lighting/deferred/swapIn.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { startedComputeStages } from './computeStages.ts'

installGpuGlobals()

/** Two stages started on `device`, labelled `label`. */
function twoStages(device: GPUDevice, label: string) {
  const module = device.createShaderModule({ label, code: '' })
  const layout = device.createPipelineLayout({ bindGroupLayouts: [] })
  return startedComputeStages(device, label, layout, module, ['a', 'b'])
}

test("started stages wanted before the session's first image hold it until they land", async () => {
  const { device, land } = gatedDevice()
  const stages = twoStages(device, 'first image stages')
  const gate = tellingGate()
  assert.equal(pipelinesCompiling(device), false, 'started: no frame waits for them yet')
  assert.equal(stages.swapped(gate), false, 'compiling: the pass waits')
  await firstImageWaits(device, gate.told, async () => {
    for (let tries = 0; tries < 5 && !stages.ready; tries++) await land()
    assert.equal(stages.swapped(gate), true, 'landed: the pass runs')
  })
})

test("started stages compiling after the first image hold no frame: a page's read waits for them, and their landing draws a view at rest again, once", async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const stages = twoStages(device, 'swapped stages')
  const gate = tellingGate()
  const { told } = gate
  assert.equal(stages.swapped(gate), false, 'compiling: the image drawn without them')
  assert.equal(stages.swapped(gate), false, 'asked again by the next image')
  const landed = async (read: Promise<undefined>) => {
    let settled = false
    void read.then(() => (settled = true))
    await new Promise((tick) => setImmediate(tick))
    assert.equal(settled, false, 'the read does not end before they land')
    for (let tries = 0; tries < 5 && told.length === 0; tries++) await land()
    assert.equal(settled, true, 'the read ends once they landed')
    assert.equal(stages.swapped(gate), true, 'landed: the pass runs')
  }
  await swappedAfterFirstImage(device, told, landed, 1)
  assert.deepEqual(told, [CAUSE.programLanded], 'a compiled set tells nothing more')
})
