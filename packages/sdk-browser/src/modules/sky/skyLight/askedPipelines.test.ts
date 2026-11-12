// A still view reads whether the sky light's capture owes it frames at every image
// (`skyCaptureOwed`, `everyImage.ts`): whether a program started after the first image still
// compiles walks only those still compiling — one landed or refused leaves the list — and makes
// nothing, so a view at rest walks no pipeline and allocates nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { leastHeapGrowth } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { noteFirstImage } from '../../../lighting/deferred/compileLedger.ts'
import type { PreparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { askedPipelines } from './askedPipelines.ts'
import { createSkyLightCapture } from './capture.ts'

test('a program started after the first image is looked at while it compiles, and no more once it landed', () => {
  const { device } = gatedDevice()
  noteFirstImage(device)
  let compiling = true,
    reads = 0
  const program = {
    ask() {},
    start() {},
    prepare: () => Promise.resolve(),
    get pending() {
      reads++
      return compiling
    },
  } as unknown as PreparedPipeline<unknown>
  const made = askedPipelines(device, () => {}, true)
  made.compiled(program)
  assert.equal(made.compiling(), true, 'compiling: the view drawn on')
  compiling = false
  assert.equal(made.compiling(), false, 'landed')
  const read = reads
  for (let image = 0; image < 100; image++) made.compiling()
  assert.equal(reads, read, 'a still view walks no pipeline')
})

test('whether a landed capture owes a still view frames is read with nothing made', async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const capture = createSkyLightCapture(device, () => {}, DEFAULT_AIR_SHAPE, () => {})
  for (let tries = 0; tries < 5 && !capture.ready; tries++) await land()
  assert.equal(capture.owed, false, 'landed, at rest')
  const least = leastHeapGrowth(() => void capture.owed)
  assert.ok(least < 50_000, `${least} bytes over ten thousand reads`)
  capture.dispose()
})
