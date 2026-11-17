// The kernels of a specified-cubemap sky light — the peak's reduction (`cubePeak`) and the half cube's
// conversion (`convertCubeHalf`) — are swapped in (`ComputeStages.swapped`): compiling after the
// session's first image, they hold no frame, the light stepping without them as before (the peak
// asked again each image, the cube written from the CPU), a page's read waits for them, and their
// landing draws a view at rest again. Before, they were read by `ready` alone: never in the ledger,
// a flush ended without them and a still view kept the image drawn before they landed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { convertCubeHalf } from './cubeHalf.ts'
import { cubePeak } from './cubePeak.ts'
import { cubePeakKernel } from './cubePeak.fixture.ts'
import { CUBE_FACES } from './layout.ts'

installGpuGlobals()

/** A gate that counts what it is told. */
function countingGate() {
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  return { told, gate }
}

/** A cube of one texel a side, its brightest channel 7. */
function cubeOfOne() {
  const texels = new Float32Array(CUBE_FACES * 3).fill(0.5)
  texels[4] = 7
  return { size: 1, texels }
}

const OWNER = {}

test("the cube peak's kernels, compiling after the first image, hold no frame: a page's read waits for them and their landing draws the view again", async () => {
  const gpu: ReturnType<typeof gatedDevice> = gatedDevice({
    ...BACKEND,
    kernel: cubePeakKernel(() => gpu.textureWrites),
  })
  const { device, land } = gpu
  noteFirstImage(device)
  const { told, gate } = countingGate()
  const cube = cubeOfOne()
  // The faces go up over the images; the reduction waits for its kernels.
  for (let image = 0; image < CUBE_FACES; image++)
    assert.equal(cubePeak(device, gate, cube, OWNER), undefined, 'compiling: no peak yet')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.ok(swapsSettled(device), "a page's read waits for them")
  for (let tries = 0; tries < 5 && told.length < 2; tries++) await land()
  assert.deepEqual(
    told,
    [CAUSE.programLanded, CAUSE.programLanded],
    'the landing of each of its two kernels draws the view again, once',
  )
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
  let peak: number | undefined
  for (let image = 0; image < 100 && peak === undefined; image++) {
    peak = cubePeak(device, gate, cube, OWNER)
    await new Promise((resolve) => setTimeout(resolve))
  }
  assert.equal(peak, 7, 'landed: the cube reduced')
  assert.equal(told.length, 2, 'a compiled kernel tells nothing more')
})

test("the peak's readback holds no frame, and a page's read and a flush wait for it: the light drawn before it is back is not the scene's", async () => {
  const gpu: ReturnType<typeof fakeDevice> = fakeDevice({
    ...BACKEND,
    kernel: cubePeakKernel(() => gpu.textureWrites),
  })
  const { device } = gpu
  noteFirstImage(device)
  const { gate } = countingGate()
  const cube = cubeOfOne()
  // The images that put the faces up and reduce them, until the float is copied back: none waits.
  for (let image = 0; image < 100 && gpu.copies.length === 0; image++) {
    assert.equal(cubePeak(device, gate, cube, OWNER), undefined, 'no peak the image it is reduced')
    if (gpu.copies.length === 0) await new Promise((resolve) => setTimeout(resolve))
  }
  assert.equal(gpu.copies.length, 1, 'the reduction submitted, its float copied back')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  const waited = swapsSettled(device)
  assert.ok(waited, "a page's read and a flush wait for the readback")
  await waited
  assert.equal(cubePeak(device, gate, cube, OWNER), 7, 'back: the peak known')
  assert.equal(swapsSettled(device), undefined, 'nothing left to wait for')
})

test("the half cube's kernel, compiling after the first image, holds no frame: a page's read waits for it and its landing draws the view again, once", async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const { told, gate } = countingGate()
  const cube = cubeOfOne()
  const texture = (format: GPUTextureFormat) =>
    device.createTexture({
      size: { width: 1, height: 1, depthOrArrayLayers: CUBE_FACES },
      format,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    })
  const floats = texture('rgba32float'),
    half = texture('rgba16float')
  assert.equal(
    convertCubeHalf(device, floats, half, cube, 1, gate),
    false,
    'compiling: the cube written from the CPU meanwhile',
  )
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.ok(swapsSettled(device), "a page's read waits for it")
  for (let tries = 0; tries < 5 && told.length === 0; tries++) await land()
  assert.deepEqual(told, [CAUSE.programLanded], 'its landing draws the view again, once')
  assert.equal(convertCubeHalf(device, floats, half, cube, 1, gate), true, 'landed: converted')
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
  assert.deepEqual(told, [CAUSE.programLanded], 'a compiled kernel tells nothing more')
})
