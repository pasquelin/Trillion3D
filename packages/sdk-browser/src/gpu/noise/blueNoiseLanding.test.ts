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
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { holdDeviceTenure } from '../core/deviceTenure.ts'

const FILE = readFileSync(join(import.meta.dirname, 'blueNoise.bin'))

type Copy = { from: GPUTexelCopyTextureInfo; to: GPUTexelCopyTextureInfo; size: number[] }

/** A device that records its textures, the texels written into them, the copies it submitted
 *  between them, and the order of its submits and destroys. */
function recordingDevice() {
  const textures: GPUTextureDescriptor[] = [],
    writes: { texture: unknown; data: Uint8Array }[] = [],
    copies: Copy[] = [],
    events: string[] = []
  const device = {
    createTexture: (descriptor: GPUTextureDescriptor) => {
      textures.push(descriptor)
      const texture = {
        label: descriptor.label,
        createView: () => ({ of: texture }),
        destroy: () => events.push(`destroy ${descriptor.label}`),
      }
      return texture
    },
    createCommandEncoder: () => {
      const encoded: Copy[] = []
      return {
        copyTextureToTexture: (
          from: GPUTexelCopyTextureInfo,
          to: GPUTexelCopyTextureInfo,
          size: number[],
        ) => encoded.push({ from, to, size }),
        finish: () => encoded,
      }
    },
    queue: {
      writeTexture: (target: GPUTexelCopyTextureInfo, data: Uint8Array) =>
        writes.push({ texture: target.texture, data }),
      submit: (buffers: Copy[][]) => {
        for (const encoded of buffers) appendAll(copies, encoded)
        events.push('submit')
      },
    },
  } as unknown as GPUDevice
  return { device, textures, writes, copies, events }
}

/** The texels of the noise texture as `gpu`'s writes and copies left them, alpha zero where none
 *  wrote: the copies run from the frame the stand-in wrote, `2 · 128` texels a row. */
function noiseTexels({ writes, copies }: ReturnType<typeof recordingDevice>, noise: unknown) {
  const out = new Uint8Array(BLUE_NOISE_PIXELS * 4)
  const frame = writes[0].data
  for (const { from, to, size } of copies) {
    assert.equal(to.texture, noise)
    const [fx, fy] = from.origin as number[],
      [tx, ty] = to.origin as number[]
    assert.ok(fx + size[0] <= 256 && fy + size[1] <= 128, 'within the frame')
    assert.ok(tx + size[0] <= 128 && ty + size[1] <= 8192, 'within the texture')
    for (let row = 0; row < size[1]; row++)
      for (let x = 0; x < size[0]; x++)
        out.set(
          frame.subarray(4 * ((fy + row) * 256 + fx + x), 4 * ((fy + row) * 256 + fx + x + 1)),
          4 * ((ty + row) * 128 + tx + x),
        )
  }
  return out
}

/** A runtime whose inputs of the light are all ready but, maybe, the noise of `device`. */
const litWorld = (device: GPUDevice) =>
  ({
    lights: {
      store: { count: 0, unlit: false, shadowedSuns: 0, shadowedLocals: 0 },
      pagedShadow: undefined,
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

test('before the file lands, a device binds its one texture, holding a seeded white noise in every frame, and the light waits', () => {
  void blueNoiseBytes(() => new Promise((resolve) => (land = resolve)))
  const other = recordingDevice()
  const noise = blueNoiseNow(gpu.device)!
  const otherNoise = blueNoiseNow(other.device)!
  assert.deepEqual(
    gpu.textures.map(({ format, size }) => [format, ...(size as number[])]),
    [
      ['rgba8unorm', 128, 8192],
      ['rgba8unorm', 256, 128],
    ],
    'the texture, and one frame of noise twice side by side',
  )
  assert.equal(noiseViewOn(gpu.device), noise.view, 'what every pass binds, from the first ask')
  assert.deepEqual([blueNoisePending(gpu.device), blueNoiseLanded(gpu.device)], [true, false])
  assert.equal(lightInputsReady(litWorld(gpu.device)), false, 'the light waits for the file')
  const [frame] = gpu.writes
  assert.equal(frame.data.length, 128 * 128 * 4 * 2, 'one frame written, 128 KiB')
  assert.equal(gpu.copies.length, 64, 'copied into each frame on the device')
  assert.deepEqual(gpu.events, ['submit', 'destroy Trillion3D blue noise stand-in'])
  const white = noiseTexels(gpu, noise.texture)
  assert.deepEqual(texels(white, 0, 2), [20, 249, 214, 255, 201, 7, 109, 255], 'seeded')
  assert.deepEqual(white, noiseTexels(other, otherNoise.texture), 'the same on every device')
  let sum = 0
  for (let at = 0; at < white.length; at += 4) {
    assert.equal(white[at + 3], 255, `texel ${at / 4} written`)
    sum += white[at] + white[at + 1] + white[at + 2]
  }
  const mean = sum / (3 * BLUE_NOISE_PIXELS)
  assert.ok(Math.abs(mean - 127.5) < 0.5, `a uniform byte's mean, ${mean}`)
  // A pixel's 64 frames are 64 texels of the noise apart: as many numbers as frames.
  for (const pixel of [0, 77, 128 * 128 - 1]) {
    const frames = Array.from({ length: 64 }, (_, z) => texels(white, z * 128 * 128 + pixel).join())
    assert.equal(new Set(frames).size, 64, `pixel ${pixel}`)
  }
})

/** A device whose world was disposed while the file was read: its tenure ended, its noise gone. */
const gone = recordingDevice()

// Behaviour: a tenure that ends while the file is read destroys its noise, and the landing writes
// nothing into it (a page's own device outlives its worlds). Mutant: `landing` writing whatever
// its tenure: the device takes the file's write into its destroyed texture.
test('a device whose tenure ended before the file lands is written nothing of it', () => {
  const release = holdDeviceTenure(gone.device)
  blueNoiseNow(gone.device)
  release()
  assert.ok(gone.events.includes('destroy Trillion3D blue noise'), 'its noise destroyed')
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
  assert.equal(gone.writes.length, 1, 'the ended tenure: its stand-in frame alone')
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
