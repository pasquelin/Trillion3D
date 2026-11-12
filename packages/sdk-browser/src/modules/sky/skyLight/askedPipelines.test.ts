// A still view reads whether the sky light's capture owes it frames at every image
// (`skyCaptureOwed`, `everyImage.ts`): whether a program started after the first image still
// compiles walks only those still compiling — one landed or refused leaves the list, a landing told
// once (`landed`), which the capture makes its own state — and makes nothing, so a view at rest walks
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

test('a program started after the first image is looked at while it compiles, its landing told once, then nothing is walked', () => {
  const { device } = gatedDevice()
  noteFirstImage(device)
  const { made, state } = program(device)
  assert.equal(made.compiling(), true, 'compiling: the view drawn on')
  assert.equal(made.landed(), false, 'nothing landed yet')
  state.compiling = false
  assert.equal(made.compiling(), false, 'landed between two images: compiling no more')
  assert.equal(made.landed(), true, 'its landing told to the caller, which makes it its state')
  assert.equal(made.landed(), false, 'once')
  const read = state.reads
  for (let image = 0; image < 100; image++) {
    made.compiling()
    made.landed()
  }
  assert.equal(state.reads, read, 'a still view walks no pipeline')
})

test('a program refused keeps no view drawn, and lands nothing', () => {
  const { device } = gatedDevice()
  noteFirstImage(device)
  const { made, state } = program(device)
  Object.assign(state, { compiling: false, refused: true })
  assert.equal(made.compiling(), false, 'refused: no image owed')
  assert.equal(made.landed(), false, 'no cube to make with it')
})

test('whether a landed capture owes a still view frames is read with nothing made', async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const capture = createSkyLightCapture(device, () => {}, DEFAULT_AIR_SHAPE, () => {})
  for (let tries = 0; tries < 5 && !capture.ready; tries++) await land()
  assert.equal(capture.owed, true, 'landed: owed until a cube made with its programs is whole')
  assert.equal(capture.owed, true, 'read again, as an image reads it: the same answer')
  const least = leastHeapGrowth(() => void capture.owed)
  assert.ok(least < 50_000, `${least} bytes over ten thousand reads`)
  capture.dispose()
})
