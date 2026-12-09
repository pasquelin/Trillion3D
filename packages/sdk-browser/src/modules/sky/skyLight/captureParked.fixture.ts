// The shared capture of the parked-capture tests: a real-time sky light capture over the backdrop on a
// recording device, the clouds a frame hands it, and the images two cubes take.
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { resolveCloudPart, type CloudPart } from '../../../../../sdk-core/src/modules/sky/clouds.ts'
import { DEFAULT_SKY_QUALITY } from '../../../../../sdk-core/src/modules/sky/quality.ts'
import { airlessAirOf } from '../../../lighting/atmosphere/airless.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { createFogStandIns } from '../../../lighting/fog/read.ts'
import { halfView, materialEntries } from '../clouds/materialEntries.fixture.ts'
import { createSkyLightCapture } from './capture.ts'
import type { SkyLightBackdrop, SkyLightInputs } from './captureInputs.ts'
import { skyLightInput } from './skyLightInput.fixture.ts'
import { CUBE_FACES, TIME_SLICE_COUNT } from './layout.ts'

/** A turn of the loop the programs compile in. */
const settle = () => new Promise((done) => setImmediate(done))

/** A capture of a light of `light` over the backdrop, sliced a face a frame (or whole at each,
 *  `sliced` false; `quality`'s settings over these), on a recording device; `landed` hears the
 *  cubes it tells. */
export function capturing(
  light: Record<string, unknown>,
  {
    sliced = true,
    landed = () => {},
    quality = {},
  }: { sliced?: boolean; landed?: () => void; quality?: Record<string, unknown> } = {},
) {
  const kit = fakeDevice()
  const { device } = kit
  const capture = createSkyLightCapture(device, () => {}, DEFAULT_AIR_SHAPE, landed)
  const base = skyLightInput(device, {})
  const part = {
    ...base.part,
    light: { ...base.part.light, affectsWorld: true, mobility: 'movable', ...light },
    quality: {
      ...base.part.quality,
      skyLightRealTimeCapture: true,
      skyLightTimeSlicing: sliced,
      skyLightFacesPerFrame: 1,
      skyLightCloudDivider: 2,
      skyLightCaptureSupersample: 1,
      ...quality,
    },
  }
  const view = halfView(device, { width: 8 })
  const shown: SkyLightBackdrop = { view, version: 1, turn: [0, 1], scale: 1 }
  /** One frame of `backdrop` and of what lies over it (`over`), a new object each as a frame makes. */
  const frame = async (backdrop = shown, over: Partial<SkyLightInputs> = {}) => {
    const input = { ...base, width: 16, position: [0, 0, 0], atmosphere: true, part, lit: 1 }
    capture.encode(device.createCommandEncoder(), {
      ...input,
      backdrop,
      ...over,
    } as unknown as SkyLightInputs)
    await settle()
  }
  /** What the device was asked to do: draws and dispatches. */
  const work = () => kit.draws.length + kit.dispatches.length
  return { kit, capture, shown, frame, work, base, part }
}

/** The label of the pass that traces a face's clouds (`captureFaces.ts`). */
export const TRACED = 'Trillion3D sky light clouds'
const WHITE = [1, 1, 1]

/** The clouds part of `fields`, at the default quality. */
export const cloudsOf = (fields: Readonly<Record<string, unknown>>) =>
  resolveCloudPart(fields, DEFAULT_SKY_QUALITY)

/** What a frame hands of the clouds of `part` at the world's `time`, over `base`'s device: the
 *  material's bindings, a blue noise and the air they are told of, with the fog and the volumes of
 *  the haze, so that the capture traces them where the part keeps them in it (`capturedClouds`). */
export function cloudsOver(device: GPUDevice, base: SkyLightInputs) {
  const { material } = materialEntries(device)
  const blueNoise = device
    .createTexture({
      size: { width: 4, height: 4 },
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  const air = { ...base.air!, volumes: airlessAirOf(device).volumes }
  const fog = createFogStandIns(device).read
  const told = { airPresent: true, lightScales: [WHITE, WHITE] }
  return (part: CloudPart, time: number) =>
    ({ air, fog, clouds: { part, material, blueNoise, time, air: told } }) as never
}

/** A real-time capture over the backdrop under drifting clouds, the world's clock moved an image at
 *  each image (`image`, of `backdrop`, the sun at `lit`), drawn until ready and 120 images on: the
 *  drift owes the view at rest at each image, and alone draws no barrier image. */
export async function drifting() {
  const { kit, capture, shown, frame, base } = capturing({ realTimeCapture: true })
  const over = cloudsOver(kit.device, base),
    clouds = cloudsOf({})
  let time = 0
  const image = (backdrop = shown, lit = 1) =>
    frame(backdrop, { ...(over(clouds, (time += 1 / 60)) as object), lit })
  for (let tries = 0; tries < 40 && !capture.ready; tries++) await image()
  for (let at = 0; at < 120; at++) await image()
  assert.equal(capture.owed, true, 'the drift owes the view at rest at each image')
  assert.equal(capture.awaited(new Map()), false, 'the drift alone: no barrier image')
  return { capture, shown, image }
}

/** The images two cubes take at a face a frame: the most a barrier draws for one read. */
export const TWO_CUBES = 2 * (TIME_SLICE_COUNT + 2 * CUBE_FACES)
