import { NOISE_SEED } from '../../../../math/src/sequence/noiseEnergy.ts'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { oncePerSharedDevice } from '../core/deviceTenure.ts'
import { standInTexture } from '../core/standIns.ts'
import {
  BLUE_NOISE_PIXELS,
  BLUE_NOISE_VOLUME,
  blueNoiseBytes,
  loadedBlueNoiseBytes,
} from './blueNoiseSource.ts'

/** The format the blue noise is kept in: the scalar mask in the red channel and the vector mask in the green and the blue, so that
 *  one texture serves a pass that samples it and a stage that reads it as a storage texture (the fragments that
 *  spare their sampled textures), where core WebGPU has storage formats of four channels alone. */
export const BLUE_NOISE_FORMAT: GPUTextureFormat = 'rgba8unorm'

/** Bytes of the texture: four a texel. */
const BLUE_NOISE_TEXTURE_BYTES = BLUE_NOISE_PIXELS * 4

/** The blue noise on a device: its texture, `width × (depth · height)` texels read by `textureLoad` (`blueNoiseWgsl.ts`), and its view. */
export interface BlueNoiseTextures {
  texture: GPUTexture
  view: GPUTextureView
}

/** The texels the file's two masks make: the scalar one, the vector one's two values, and an opaque alpha. */
function texelsOf(bytes: Uint8Array) {
  const texels = new Uint8Array(BLUE_NOISE_TEXTURE_BYTES)
  for (let pixel = 0; pixel < BLUE_NOISE_PIXELS; pixel++) {
    texels[4 * pixel] = bytes[pixel]
    texels[4 * pixel + 1] = bytes[BLUE_NOISE_PIXELS + 2 * pixel]
    texels[4 * pixel + 2] = bytes[BLUE_NOISE_PIXELS + 2 * pixel + 1]
    texels[4 * pixel + 3] = 255
  }
  return texels
}

/** The columns the stand-in's frame `z` is turned by: `z` times this, modulo the width. Odd, so that
 *  the 64 frames take 64 columns apart, near the width over the golden ratio, so that they spread. */
const STAND_IN_TURN = 79

/**
 * The texels of one frame of white noise, three bytes a texel from the engine's seeded generator,
 * the alpha opaque, each row written twice side by side — `2 · width × height` texels. The same on
 * every run, and unbiased where a pass draws its samples from it, where a uniform value would draw
 * every sample alike. The words are little-endian: red is their low byte, alpha their high one.
 */
function standInFrame() {
  const { width, height } = BLUE_NOISE_VOLUME
  const words = new Uint32Array(2 * width * height)
  const random = mulberry32(NOISE_SEED)
  for (let row = 0; row < words.length; row += 2 * width)
    for (let x = 0; x < width; x++)
      words[row + x] = words[row + width + x] = (random() * 0x1000000) | 0xff000000
  return new Uint8Array(words.buffer)
}

/**
 * The noise `texture` holds until the file's lands (`blueNoiseNow`): one frame of white noise
 * (`standInFrame`) written once, then copied on the device into each of the 64 frames, the frame
 * `z` turned by `z · STAND_IN_TURN` columns — the frame 0 as drawn. A pixel's 64 frames are then 64
 * texels of the noise, as independent as 64 drawn apart: the passes that read several frames of a
 * pixel at once (a ray each, a sample each) draw as many numbers. Every frame is written before
 * any pass reads one: the copies are submitted now, ahead of every image.
 */
function writeStandIn(device: GPUDevice, texture: GPUTexture) {
  const { width, height, depth } = BLUE_NOISE_VOLUME
  const frame = device.createTexture({
    label: 'Trillion3D blue noise stand-in',
    size: [2 * width, height],
    format: BLUE_NOISE_FORMAT,
    usage: GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST,
  })
  device.queue.writeTexture({ texture: frame }, standInFrame(), { bytesPerRow: 2 * width * 4 }, [
    2 * width,
    height,
  ])
  const encoder = device.createCommandEncoder({ label: 'Trillion3D blue noise stand-in' })
  for (let z = 0; z < depth; z++)
    encoder.copyTextureToTexture(
      { texture: frame, origin: [(z * STAND_IN_TURN) % width, 0] },
      { texture, origin: [0, z * height] },
      [width, height],
    )
  device.queue.submit([encoder.finish()])
  // Freed once the copies submitted are done.
  frame.destroy()
}

/** Writes `texels` over the whole of the noise `texture`. */
function writeTexels(device: GPUDevice, texture: GPUTexture, texels: Uint8Array) {
  const { width, height, depth } = BLUE_NOISE_VOLUME
  device.queue.writeTexture(
    { texture },
    texels as Uint8Array<ArrayBuffer>,
    { bytesPerRow: width * 4 },
    [width, height * depth],
  )
}

/** The blue noise texture made on `device`, holding `texels`, else the stand-in (`writeStandIn`). */
function createBlueNoiseTextures(device: GPUDevice, texels?: Uint8Array): BlueNoiseTextures {
  const { width, height, depth } = BLUE_NOISE_VOLUME
  const texture = device.createTexture({
    label: 'Trillion3D blue noise',
    size: [width, height * depth],
    format: BLUE_NOISE_FORMAT,
    usage:
      GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_DST,
  })
  if (texels) writeTexels(device, texture, texels)
  else writeStandIn(device, texture)
  return { texture, view: texture.createView() }
}

/** What a device holds of its blue noise: its texture, whether the file's noise is in it, whether
 *  it was refused, and the promise that settles once it landed or was refused. */
interface DeviceNoise {
  textures?: BlueNoiseTextures
  landed: boolean
  refused: boolean
  promise: Promise<BlueNoiseTextures>
}

/** The file's noise written into the texture of `entry` once read (`blueNoiseBytes`, once for
 *  every device); a refused read refuses the device. */
async function landing(device: GPUDevice, entry: DeviceNoise, textures: BlueNoiseTextures) {
  try {
    const texels = texelsOf(await blueNoiseBytes())
    // A tenure that ended while the file was read destroyed this noise: nothing to write it into.
    if (deviceNoise.known(device) !== entry) return textures
    writeTexels(device, textures.texture, texels)
  } catch (error) {
    entry.refused = true
    throw error
  }
  entry.landed = true
  return textures
}

/**
 * The blue noise of `device`, made at its first ask, once for every session the device's tenure
 * holds (`deviceTenure.ts`): its one texture at once, holding the file's noise where the file was
 * read, else the stand-in (`writeStandIn`) that the file's is written over once read. A refusal
 * (the budget, the file missing) is the device's answer and is not asked again; where the file
 * alone was refused, the stand-in stays.
 */
const deviceNoise = oncePerSharedDevice((device: GPUDevice) => {
  const entry = { landed: false, refused: false } as DeviceNoise
  const bytes = loadedBlueNoiseBytes()
  try {
    const textures = createBlueNoiseTextures(device, bytes && texelsOf(bytes))
    entry.textures = textures
    entry.landed = !!bytes
    entry.promise = bytes ? Promise.resolve(textures) : landing(device, entry, textures)
  } catch (error) {
    entry.refused = true
    entry.promise = Promise.reject(error)
  }
  // A refusal is answered by `blueNoiseRefused`: no caller has to catch it.
  entry.promise.catch(() => undefined)
  return entry
})

/** The blue noise of `device` once the file's is in its texture: what a reading of the file's
 *  noise itself waits for. It rejects where the noise was refused. No image waits for it. */
export const blueNoiseTextures = (device: GPUDevice): Promise<BlueNoiseTextures> =>
  deviceNoise(device).promise

/** Whether `device` was refused its blue noise: the file could not be read, or the budget had no room. */
export const blueNoiseRefused = (device: GPUDevice) => deviceNoise.known(device)?.refused === true

/** The blue noise of `device`, made at its first ask, none where the budget refused it: the one
 *  texture every pass binds, holding the stand-in until the file's lands in it. No image waits
 *  for the file; the light does (`blueNoisePending`), so that no history keeps the stand-in. */
export const blueNoiseNow = (device: GPUDevice): BlueNoiseTextures | undefined =>
  deviceNoise(device).textures

/** Whether the file's noise is in the texture of `device`: what the graph frame tells the dithered
 *  cutouts. Asks nothing. */
export const blueNoiseLanded = (device: GPUDevice) => deviceNoise.known(device)?.landed === true

/** Whether the blue noise of `device` was asked and its file is still on its way, neither landed
 *  nor refused: the light waits for it (`lighting/lightInputsReady.ts`). Asks nothing. */
export function blueNoisePending(device: GPUDevice | undefined) {
  const noise = device && deviceNoise.known(device)
  return !!noise && !noise.landed && !noise.refused
}

/** The one texel a pass bound before its device asked the blue noise binds in its place
 *  (`noiseViewOn`): a single texel the passes do not read, the graph frame saying whether the
 *  noise is there (`frame/render/graphFrame.ts`). */
const neutral = oncePerSharedDevice((device: GPUDevice) =>
  standInTexture(device, 'Trillion3D neutral noise', BLUE_NOISE_FORMAT, {
    storage: true,
  }).createView(),
)

/** The blue noise view a pass binds on `device`: the engine's once asked, else the neutral one. */
export const noiseViewOn = (device: GPUDevice) =>
  deviceNoise.known(device)?.textures?.view ?? neutral(device)
