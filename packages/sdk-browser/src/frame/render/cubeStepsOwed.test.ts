// A flush ends on the light the scene's cubes give: the cube work its images step — a big cube's faces put up for its peak, the
// ambient chain filtered level by level, the sky light's cube written — is drawn on by the barrier while each image steps it
// (`cubeStepsOwed`, after the ledger's `swapsSettled`), where the flush ended as soon as nothing compiled or read back, the cube
// half up and the chain half filtered. A kernel refused ends the answer within an image: the barrier never loops on work that
// no image moves on. The flush's loop is run as `flush.ts` runs it: each answer awaited, an image drawn after it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { AMBIENT_CUBEMAP_RULES } from '../../../../sdk-core/src/contracts/ambientCubemapOptions.ts'
import {
  mergeModuleParts,
  resolveModuleOption,
} from '../../../../sdk-core/src/modules/descriptor.ts'
import {
  DEFAULT_SKY_QUALITY,
  SKY_MODULE,
  resolveSky,
} from '../../../../sdk-core/src/modules/sky/engine.ts'
import {
  noteFirstImage,
  swapsSettled,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import {
  ambientCubemapPending,
  ambientCubemapReady,
  ambientCubemapResources,
} from '../../lighting/deferred/ambientCubemapFrame.ts'
import {
  cubePeakKernel,
  followSkyCubemaps,
  type SkyCubemaps,
} from '../../modules/sky/kit.fixture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { cubeStepsOwed } from './cubeStepsOwed.ts'

installGpuGlobals()

const NO_GATE: LandingGate = { resourcesChanged() {} }

/** A cube of `size` texels a side, every channel `value`. */
const cubeOf = (size: number, value = 0.5) => ({
  size,
  texels: new Float32Array(6 * size * size * 3).fill(value),
})

/** A device whose last-mip kernel answers the cube peak, its compiles async where `async`, its first image shown: what an
 *  image asks after it is swapped in, no frame held. */
function shownDevice(async = false) {
  const gpu: ReturnType<typeof fakeDevice> = fakeDevice({
    ...BACKEND,
    asyncPipelines: async,
    kernel: cubePeakKernel(() => gpu.textureWrites),
  })
  noteFirstImage(gpu.device)
  return gpu
}

/** A runtime of the parts the ambient chain and the barrier read, lit by `data`. */
function ambientRuntime(device: GPUDevice, data: ReturnType<typeof cubeOf>) {
  return {
    context: { ...resolveSettings(AMBIENT_CUBEMAP_RULES, {}), ambientCubemap: data },
    lights: {},
    gpu: { device },
    run: { gate: NO_GATE },
  } as unknown as WebgpuPagesRuntime
}

/** The flush's barrier over the cube work (`barrierAnswer`'s last terms): each answer awaited, then `redraw`; the images drawn. */
async function flushed(rt: WebgpuPagesRuntime, pending: () => boolean, redraw: () => void) {
  const device = rt.gpu.device!
  const answer = () => swapsSettled(device) ?? cubeStepsOwed(rt, pending())
  let images = 0
  for (let next = answer(); next && images < 1000; next = answer()) {
    await next
    redraw()
    images++
  }
  return images
}

test('a flush over a big cube ends on its ambient chain whole: the images that filter its levels are drawn on', async () => {
  // A side whose first level alone passes what an image filters: the chain takes images after its kernels land.
  const { device } = shownDevice()
  const rt = ambientRuntime(device, cubeOf(256))
  const redraw = () => void ambientCubemapResources(rt, true)
  // The interactive image before the flush.
  redraw()
  const images = await flushed(rt, () => ambientCubemapPending(rt), redraw)
  assert.ok(ambientCubemapReady(rt), 'the flush ends on the chain whole, its light bound')
  assert.equal(ambientCubemapPending(rt), false)
  assert.ok(images < 50, `within the steps of one chain: ${images} images`)
  assert.equal(cubeStepsOwed(rt, ambientCubemapPending(rt)), undefined, 'nothing owed after it')
})

test('a flush over a big specified cubemap ends on the sky light holding it whole: the images that put its faces up are drawn on', async () => {
  // Two faces of this side go up an image: its peak waits for three.
  const { device } = shownDevice()
  const rt = { gpu: { device }, run: {} } as unknown as WebgpuPagesRuntime
  const part = resolveSky(
    mergeModuleParts(SKY_MODULE, [
      resolveModuleOption(SKY_MODULE, {
        skyLight: {
          realTimeCapture: false,
          sourceType: 'specifiedCubemap',
          cubemap: cubeOf(512),
        },
      }) as never,
    ]),
    DEFAULT_SKY_QUALITY,
  ).skyLight!
  const held: SkyCubemaps = {}
  let cubes = followSkyCubemaps(device, NO_GATE, held, part)
  assert.equal(cubes.cubemap, undefined, 'the interactive image: its faces going up')
  await flushed(
    rt,
    () => held.pending === true,
    () => void (cubes = followSkyCubemaps(device, NO_GATE, held, part)),
  )
  assert.ok(cubes.cubemap, 'the flush ends on the light holding the cube')
  assert.equal(held.pending, false, 'whole')
})

test('a flush whose ambient filter kernel is refused ends within an image: no image steps the chain, nothing is owed', async () => {
  const { device } = shownDevice(true)
  const compile = device.createComputePipelineAsync.bind(device)
  device.createComputePipelineAsync = async (descriptor) => {
    if (descriptor.label?.startsWith('Trillion3D ambient cubemap filter'))
      throw new Error('refused')
    return compile(descriptor)
  }
  const rt = ambientRuntime(device, cubeOf(64))
  const redraw = () => void ambientCubemapResources(rt, true)
  redraw()
  const images = await flushed(rt, () => ambientCubemapPending(rt), redraw)
  assert.ok(images < 20, `bounded: ${images} images`)
  assert.equal(ambientCubemapReady(rt), undefined, 'the chain never filtered')
  assert.equal(ambientCubemapPending(rt), true, 'still owed, but no image steps it')
  assert.equal(
    cubeStepsOwed(rt, ambientCubemapPending(rt)),
    undefined,
    'kept ended while no step is made',
  )
})
