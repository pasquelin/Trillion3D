// A still view reads whether the sky light's capture owes it frames at every image
// (`skyCaptureOwed`, `everyImage.ts`): whether a program started after the first image still
// compiles walks only those still compiling — one landed is told once more, the image after it
// landing drawn, then leaves the list with any refused — and makes nothing, so a view at rest walks
// no pipeline and allocates nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { leastHeapGrowth } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { noteFirstImage } from '../../../lighting/deferred/compileLedger.ts'
import type { PreparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { askedPipelines } from './askedPipelines.ts'
import { createSkyLightCapture } from './capture.ts'

/** A program started after the first image, compiling until `landed` or `refused` says, that
 *  counts the looks at it. */
function program(device: GPUDevice) {
  const state = { compiling: true, refused: false, reads: 0 }
  const pipeline = {
    ask() {},
    start() {},
    prepare: () => Promise.resolve(),
    get pending() {
      state.reads++
      return state.compiling
    },
    get ready() {
      return !state.compiling && !state.refused
    },
  } as unknown as PreparedPipeline<unknown>
  const made = askedPipelines(device, () => {}, true)
  made.compiled(pipeline)
  return { made, state }
}

test('a program started after the first image is looked at while it compiles, told once more as it landed — the image after it is drawn —, then no more', () => {
  const { device } = gatedDevice()
  noteFirstImage(device)
  const { made, state } = program(device)
  assert.equal(made.compiling(), true, 'compiling: the view drawn on')
  state.compiling = false
  assert.equal(made.compiling(), true, 'landed between two images: the image after it is drawn')
  assert.equal(made.compiling(), false, 'drawn: at rest')
  const read = state.reads
  for (let image = 0; image < 100; image++) made.compiling()
  assert.equal(state.reads, read, 'a still view walks no pipeline')
})

test('a program refused keeps no view drawn', () => {
  const { device } = gatedDevice()
  noteFirstImage(device)
  const { made, state } = program(device)
  Object.assign(state, { compiling: false, refused: true })
  assert.equal(made.compiling(), false, 'refused: no image owed')
})

test('whether a landed capture owes a still view frames is read with nothing made', async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const capture = createSkyLightCapture(device, () => {}, DEFAULT_AIR_SHAPE, () => {})
  for (let tries = 0; tries < 5 && !capture.ready; tries++) await land()
  assert.equal(capture.owed, true, 'landed: the image after it drawn')
  assert.equal(capture.owed, false, 'at rest')
  const least = leastHeapGrowth(() => void capture.owed)
  assert.ok(least < 50_000, `${least} bytes over ten thousand reads`)
  capture.dispose()
})
