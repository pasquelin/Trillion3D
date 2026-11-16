// Shared by the exposure frame tests: a lit view, one image of it on a fake device, and the meter's buffers.
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { EXPOSURE_RULES } from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { takeGraphClocks, newGraphClocks } from '../../materials/graph/clocks.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { SceneChain } from '../filters/sceneChain.ts'
import { encodeExposure } from './frame.ts'
import { EXPOSURE_BYTES, METER_PARAMS } from './meterLayout.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { filterPrograms } from '../filters/filterPrograms.ts'
import {
  askExposurePrograms,
  loadAutoExposureCode,
  meterPrograms,
} from '../../modules/autoExposure/kit.fixture.ts'
import { beginPreExposure } from './pre.ts'
import { commitSubmitted } from '../../gpu/core/frameRetire.ts'

/** A lit view as the exposure reads it: its settings over the defaults, its scene's exposure, the
 *  world's clock when it has one, the image clocks `takeGraphClocks` fills each image. */
export function viewOf(
  device: GPUDevice,
  options: { exposure?: unknown; worldClock?: Float64Array; settings?: object } = {},
) {
  const { exposure = 'auto', worldClock, settings = {} } = options
  return {
    lights: { store: { environment: { exposure }, unlit: false } },
    gpu: {
      deferred: {
        uniform: device.createBuffer({
          size: 1024,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
        }),
      },
    },
    context: { ...resolveSettings(EXPOSURE_RULES, {}), ...settings, worldClock },
    run: {
      diagnostic: 'beauty',
      graphClocks: newGraphClocks(),
      gate: { temporalRevision: 0 },
    },
    views: { active: { overrides: { post: true } } },
  } as unknown as WebgpuPagesRuntime
}

/** What an image of the view is drawn from: its size, the image metered and the scene's chain —
 *  `null` for none, an image the meter measures nothing of. */
export type ImageParts = { size?: number[]; view?: GPUTextureView; scene?: SceneChain | null }

/** One image of the view at wall time `wall` ms encoded into `encoder`: the clocks taken as the
 *  frame takes them, the pre-exposure begun, the exposure encoded. */
export function encodedImage(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  wall: number,
  {
    size = [1920, 1080],
    view = {} as GPUTextureView,
    scene = { need: () => undefined, view: () => ({}) } as unknown as SceneChain,
  }: ImageParts = {},
) {
  takeGraphClocks(rt.run.graphClocks, rt.context.worldClock, wall)
  const pre = beginPreExposure(rt, encoder)
  const settings = resolveSettings(EXPOSURE_RULES, rt.context)
  encodeExposure(rt, device, encoder, scene ?? undefined, view, size, false, settings, pre)
  return pre
}

/** One image of the view at wall time `wall` ms (`encodedImage`), submitted: what it encoded runs
 *  and what it recorded is the meter's (`commitOnSubmit`). */
export function image(rt: WebgpuPagesRuntime, device: GPUDevice, wall: number, parts?: ImageParts) {
  const encoder = device.createCommandEncoder()
  const pre = encodedImage(rt, device, encoder, wall, parts)
  device.queue.submit([encoder.finish()])
  commitSubmitted(encoder)
  return pre
}

/** The meter's buffers on the fake device, by what they hold (their sizes tell them apart). */
export function metersOf(buffers: { size: number; data: Uint8Array }[]) {
  const words = (size: number) => {
    const found = buffers.find((buffer) => buffer.size === size)!
    return new Float32Array(found.data.buffer, found.data.byteOffset, size / 4)
  }
  return {
    uniform: () => words(METER_PARAMS.words * 4),
    exposure: () => words(EXPOSURE_BYTES),
  }
}

/** A fake device with the meter's programs and the filters it reads compiled, the automatic
 *  exposure's code loaded, which lends the meter its measure; `deferred`, it runs the commands of
 *  an encoder when it is submitted, none of one dropped. */
export async function readyDevice({ deferred = false } = {}) {
  await loadAutoExposureCode()
  const made = fakeDevice({ deferred })
  askExposurePrograms(made.device, true, { resourcesChanged: () => undefined })
  const programs = meterPrograms(made.device)
  await Promise.all(
    [programs.measure, programs.basic, programs.setup, programs.adapt].map((p) => p.prepare()),
  )
  await filterPrograms(made.device).prepare([
    ['halve', HDR_FORMAT],
    ['halveWide', HDR_FORMAT],
  ])
  return made
}
