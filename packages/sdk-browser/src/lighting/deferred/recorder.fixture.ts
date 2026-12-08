// The deferred lighting's frames, drawn on the kit's device: the program each frame is lit with.
import { createDeferredLighting } from './deferred.ts'
import type { SurfaceBuffer } from '../../materials/surface/surfaceBuffer.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from './compileLedger.ts'
import type { PerLightLights } from '../../modules/shadows/engine.ts'

/** A frame's surfaces, of nothing but their identity. */
export function surfaceOf() {
  const views = [0, 1, 2, 3].map(() => ({}) as GPUTextureView)
  return {
    views: () => views,
    stores: () => [views[0], views[3]],
    subsurfaceView: {} as GPUTextureView,
    lobesView: {} as GPUTextureView,
  } as unknown as SurfaceBuffer
}

/** The frames of `lighting`, made on `gpu`, each lit with `direct` on the surfaces `on` (the recorder's own unless named), and
 *  the label of the program each frame was lit with: the name its sun pass's draw of plain surfaces carries, less the pass's. */
export function recorder(
  gpu: ReturnType<typeof fakeDevice>,
  lighting: Awaited<ReturnType<typeof createDeferredLighting>>,
) {
  const encoder = gpu.device.createCommandEncoder()
  const labels = () =>
    gpu.draws
      .map(({ pipeline }) => (pipeline as { label?: string }).label ?? '')
      .filter((label) => label.endsWith('_SUN_SIMPLE'))
      .map((label) => label.slice(0, -'_SUN_SIMPLE'.length))
  const surface = surfaceOf(),
    view = {} as GPUTextureView,
    lights = {} as GPUBuffer
  const draw = (
    direct: {
      narrow?: boolean
      unshadowed?: boolean
      rectless?: boolean
      lobeless?: boolean
      skyShadowing?: { bent: GPUBuffer; params: GPUBuffer }
      skyPlanned?: boolean
      bounceGrid?: GPUBuffer
      perLight?: PerLightLights
      pagedShadowMask?: GPUTextureView
    },
    on: SurfaceBuffer = surface,
  ) => {
    lighting.bind(on, view, view, true, { lights, ...direct })
    if (lighting.usesContract) lighting.light(encoder, view)
    return lighting.usesContract
  }
  return { labels, draw }
}

/** The labels of a new lighting's frames of the narrower case `twin` (no rectangle, no shadow slot): the first while its program
 *  compiles, then, settled, the case, the plain one and the case again — its plain twin compiled beside it lights the plain at once. */
export async function twinLabels(twin: 'rectless' | 'unshadowed') {
  const gpu = fakeDevice()
  const lighting = await createDeferredLighting(gpu.device)
  const { labels, draw } = recorder(gpu, lighting)
  const frame = (on: boolean) => draw({ [twin]: on })
  frame(true)
  await lighting.settle()
  frame(true)
  frame(false)
  frame(true)
  lighting.dispose()
  return labels()
}

/** A lighting on a kit device whose image wears no lobe: lit by the lobeless program, drawn twice
 *  — before and after its programs settled, the fog pass the lit frame asked included. */
export async function lobelessLighting() {
  const gpu = fakeDevice(),
    { device } = gpu
  const lighting = await createDeferredLighting(device)
  const { labels, draw } = recorder(gpu, lighting)
  draw({ lobeless: true })
  await lighting.settle()
  draw({ lobeless: true })
  await pipelinesSettled(device)
  return { gpu, device, lighting, labels, draw }
}
