// No image waits for the blue noise's file: a device's noise is one texture from its first ask,
// holding a white noise until the file's is written over it. The light waits for the file (its
// histories and the noise's clock begin once it lands), and a refused file leaves the white noise.
// The file is not read for this process (no kit device): the tests refuse it, then land it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BLUE_NOISE_PIXELS, blueNoiseBytes } from './blueNoiseSource.ts'
import {
  blueNoiseLanded,
  blueNoiseNow,
  blueNoisePending,
  blueNoiseRefused,
  blueNoiseTextures,
  noiseViewOn,
} from './blueNoiseTextures.ts'
import { lightInputsReady } from '../../lighting/lightInputsReady.ts'
import { askDeviceNoise } from '../../frame/prepare/blueNoiseAsk.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { phasesOf, session } from '../../frame/render/noiseFrame.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

const FILE = readFileSync(join(import.meta.dirname, 'blueNoise.bin'))

/** A device that records its textures and the texels written into them. */
function recordingDevice() {
  const textures: GPUTextureDescriptor[] = [],
    writes: { texture: unknown; data: Uint8Array }[] = []
  const device = {
    createTexture: (descriptor: GPUTextureDescriptor) => {
      textures.push(descriptor)
      const texture = { label: descriptor.label, createView: () => ({ of: texture }) }
      return texture
    },
    queue: {
      writeTexture: (target: GPUTexelCopyTextureInfo, data: Uint8Array) =>
        writes.push({ texture: target.texture, data }),
    },
  } as unknown as GPUDevice
  return { device, textures, writes }
}

/** A runtime whose inputs of the light are all ready but, maybe, the noise of `device`. */
const litWorld = (device: GPUDevice) =>
  ({
    lights: {
      store: { count: 0, unlit: false, shadowedSuns: 0, shadowedLocals: 0 },
      vsm: undefined,
    },
    vis: { textures: { counters: { pending: 0, pendingCoarse: 0 } } },
    run: { textureConverging: false },
    context: {},
    gpu: { device },
  }) as unknown as WebgpuPagesRuntime

/** The texel the file gives the pixel `pixel`: the scalar mask, the vector mask's pair, opaque. */
const fileTexel = (pixel: number) => [
  FILE[pixel],
  FILE[BLUE_NOISE_PIXELS + 2 * pixel],
  FILE[BLUE_NOISE_PIXELS + 2 * pixel + 1],
  255,
]

/** The texels of `data` from the pixel `from`, `count` of them. */
const texels = (data: Uint8Array, from: number, count = 1) =>
  Array.from(data.subarray(4 * from, 4 * (from + count)))

installGpuGlobals()

test('a refused file leaves the white noise: the device is refused, nothing waits for it, and the light begins', async () => {
  const refused = blueNoiseBytes(() => Promise.reject(new Error('absent')))
  const gpu = recordingDevice()
  const noise = blueNoiseNow(gpu.device)
  assert.ok(noise, 'the texture is made before the file is read')
  await assert.rejects(refused)
  await assert.rejects(blueNoiseTextures(gpu.device))
  assert.equal(blueNoiseRefused(gpu.device), true)
  assert.equal(blueNoisePending(gpu.device), false)
  assert.equal(blueNoiseLanded(gpu.device), false, 'the cutouts do not dither by the white noise')
  assert.equal(gpu.writes.length, 1, 'the white noise stays')
  assert.equal(blueNoiseNow(gpu.device), noise, 'not asked again')
  assert.equal(lightInputsReady(litWorld(gpu.device)), true)
})

// The read the next two tests share, which the last one lands.
let land!: (bytes: BufferSource) => void
const gpu = recordingDevice()

test('before the file lands, a device binds its one texture, holding a seeded white noise, and the light waits', () => {
  void blueNoiseBytes(() => new Promise((resolve) => (land = resolve)))
  const other = recordingDevice()
  const noise = blueNoiseNow(gpu.device)!
  blueNoiseNow(other.device)
  assert.deepEqual(
    gpu.textures.map(({ format, size }) => [format, ...(size as number[])]),
    [['rgba8unorm', 128, 8192]],
  )
  assert.equal(noiseViewOn(gpu.device), noise.view, 'what every pass binds, from the first ask')
  assert.deepEqual([blueNoisePending(gpu.device), blueNoiseLanded(gpu.device)], [true, false])
  assert.equal(lightInputsReady(litWorld(gpu.device)), false, 'the light waits for the file')
  const [white] = gpu.writes
  assert.equal(white.data.length, BLUE_NOISE_PIXELS * 4)
  assert.deepEqual(texels(white.data, 0, 2), [20, 249, 214, 255, 201, 7, 109, 255], 'seeded')
  assert.deepEqual(white.data, other.writes[0].data, 'the same on every device')
  let sum = 0
  for (let at = 0; at < white.data.length; at += 4) {
    assert.equal(white.data[at + 3], 255)
    sum += white.data[at] + white.data[at + 1] + white.data[at + 2]
  }
  const mean = sum / (3 * BLUE_NOISE_PIXELS)
  assert.ok(Math.abs(mean - 127.5) < 0.5, `a uniform byte's mean, ${mean}`)
})

test('the landing writes the file over the white noise, moves the resources once and begins the light: the noise leaves phase zero, the temporal history drops', async () => {
  const noise = blueNoiseNow(gpu.device)!
  const world = session()
  const causes: number[] = []
  Object.assign(world.rt, { lights: { buffer: {}, store: { unlit: false } } })
  Object.assign(world.rt.gpu, { device: gpu.device })
  Object.assign(world.rt.run.gate, { resourcesChanged: (cause: number) => causes.push(cause) })
  for (let image = 0; image < 3; image++) askDeviceNoise(world.rt, gpu.device)
  assert.deepEqual(phasesOf(world, 1, 12), Array(12).fill(0), 'the light has not begun')
  const taa = world.rt.gpu.temporal!.frame
  taa.hasHistory = true

  land(new Uint8Array(FILE))
  assert.equal(await blueNoiseTextures(gpu.device), noise, 'the same texture, the same view')
  assert.deepEqual(causes, [CAUSE.blueNoiseLanded], 'told once, however often asked')
  assert.equal(gpu.writes.length, 2)
  const [, file] = gpu.writes
  assert.equal(file.texture, noise.texture)
  for (const pixel of [0, 1, 777, BLUE_NOISE_PIXELS - 1])
    assert.deepEqual(texels(file.data, pixel), fileTexel(pixel))
  assert.deepEqual([blueNoisePending(gpu.device), blueNoiseLanded(gpu.device)], [false, true])
  assert.equal(lightInputsReady(litWorld(gpu.device)), true)
  assert.deepEqual(phasesOf(world, 13, 15), [0, 1, 2], 'the clock counts from the landing')
  assert.equal(taa.hasHistory, false, "the stand-in's history is dropped")

  const late = recordingDevice()
  blueNoiseNow(late.device)
  assert.equal(late.writes.length, 1, 'a device asked after the landing holds the file at once')
  assert.deepEqual(texels(late.writes[0].data, 5), fileTexel(5))
  assert.equal(blueNoiseLanded(late.device), true)
})
