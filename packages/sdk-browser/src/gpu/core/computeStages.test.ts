// Compute stages started together (`startedComputeStages`) are swapped in as one set (`swapped`):
// the session's first image waits for them; after it, no frame does, a page's read does
// (`swapsSettled`), and their landing tells the frame gate once, so a view at rest is drawn again
// with them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { startedComputeStages } from './computeStages.ts'

installGpuGlobals()

/** Two stages started on `device`, labelled `label`. */
function twoStages(device: GPUDevice, label: string) {
  const module = device.createShaderModule({ label, code: '' })
  const layout = device.createPipelineLayout({ bindGroupLayouts: [] })
  return startedComputeStages(device, label, layout, module, ['a', 'b'])
}

/** A gate that counts what it is told. */
function countingGate() {
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  return { told, gate }
}

test("started stages wanted before the session's first image hold it until they land", async () => {
  const { device, land } = gatedDevice()
  const stages = twoStages(device, 'first image stages')
  const { gate } = countingGate()
  assert.equal(pipelinesCompiling(device), false, 'started: no frame waits for them yet')
  assert.equal(stages.swapped(gate), false, 'compiling: the pass waits')
  assert.equal(pipelinesCompiling(device), true, 'the first image waits for them')
  for (let tries = 0; tries < 5 && !stages.ready; tries++) await land()
  assert.equal(stages.swapped(gate), true, 'landed: the pass runs')
  assert.equal(pipelinesCompiling(device), false, 'nothing held once they landed')
})

test("started stages compiling after the first image hold no frame: a page's read waits for them, and their landing draws a view at rest again, once", async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const stages = twoStages(device, 'swapped stages')
  const { told, gate } = countingGate()
  assert.equal(stages.swapped(gate), false, 'compiling: the image drawn without them')
  assert.equal(stages.swapped(gate), false, 'asked again by the next image')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  const read = swapsSettled(device)
  assert.ok(read, "a page's read waits for them")
  let settled = false
  void read.then(() => (settled = true))
  await new Promise((tick) => setImmediate(tick))
  assert.equal(settled, false, 'the read does not end before they land')
  for (let tries = 0; tries < 5 && told.length === 0; tries++) await land()
  assert.deepEqual(told, [CAUSE.programLanded], 'their landing draws the view again, once')
  assert.equal(settled, true, 'the read ends once they landed')
  assert.equal(stages.swapped(gate), true, 'landed: the pass runs')
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
  assert.deepEqual(told, [CAUSE.programLanded], 'a compiled set tells nothing more')
})
