// The decode's reads a frame makes allocate nothing (`decode.ts`): whether every stage is compiled
// (`ready`), which the binning and the shadow casters ask at each frame, the same asked by the
// owner of the copies' variant, which swaps it in (`compiled`), and a pass's chain of stages
// (`chain`), which the binning's readiness walks. Measured as the optimiser compiles them, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): a closure or a
// list made a read weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import {
  compiledOrSwapped,
  followLanding,
  noteFirstImage,
} from '../../lighting/deferred/compileLedger.ts'
import { RASTER_PASS_MAIN, RASTER_PASS_POST, type RasterPass } from '../raster/contract.ts'
import { createGpuDecode } from './decode.ts'

test('asking whether the decode is compiled makes nothing, while its stages compile and once all landed', async () => {
  const { device, land } = gatedDevice()
  const decode = createGpuDecode(device)
  let compiled = 0
  const read = () => {
    if (decode.ready) compiled++
  }
  const compiling = grown(read)
  assert.equal(compiled, 0, 'compiling: no read finds it compiled')
  assert.ok(compiling < SAMPLES, `${compiling} bytes over ${SAMPLES} reads while it compiles`)
  await land()
  const landed = grown(read)
  assert.ok(compiled > 0, 'landed: compiled')
  assert.ok(landed < SAMPLES, `${landed} bytes over ${SAMPLES} reads once it landed`)
})

test('asking at each frame’s entry whether the copies’ variant swapped in after the first image is compiled makes nothing, while it compiles and once it landed', async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const variant = createGpuDecode(device, true)
  const gate = { resourcesChanged() {} }
  let compiled = 0
  const ask = () => {
    if (variant.compiled(gate, 1)) compiled++
  }
  // The first entry starts its compiles and follows them, once.
  ask()
  const compiling = grown(ask, [compiledOrSwapped, followLanding])
  assert.equal(compiled, 0, 'compiling: drawn without it at every entry')
  assert.ok(compiling < SAMPLES, `${compiling} bytes over ${SAMPLES} entries while it compiles`)
  await land()
  const landed = grown(ask)
  assert.ok(compiled > 0, 'landed: compiled')
  assert.ok(landed < SAMPLES, `${landed} bytes over ${SAMPLES} entries once it landed`)
})

test('a pass’s chain of stages is one list a pass, read at each frame without making one', () => {
  const { device } = gatedDevice()
  const decode = createGpuDecode(device)
  assert.equal(decode.chain(RASTER_PASS_MAIN), decode.chain(RASTER_PASS_MAIN), 'the same list')
  assert.notEqual(decode.chain(RASTER_PASS_MAIN), decode.chain(RASTER_PASS_POST), 'one a pass')
  let length = 0
  const read = (i: number) => {
    length = decode.chain((i & 1) as RasterPass).length
  }
  const bytes = grown(read, [decode.chain])
  assert.equal(length, 3, 'the plan, the decode and the deformation’s plan')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} reads`)
})
