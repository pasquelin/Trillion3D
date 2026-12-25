import { OVER, TRANSMIT } from '../../materials/surface/materialBlending.ts'
import { drawFullscreenTriangle } from '../../gpu/shader/fullscreenTriangle.ts'
import { startedFullscreenPipeline } from '../deferred/fullscreen.ts'
import { loadedColourTarget } from '../../gpu/core/passTargets.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import {
  cloudShadeResources,
  sameCloudShadow,
  sameShadowMaps,
  shadowMapResources,
  type AirGroups,
} from './bindings.ts'
import { FRAME_LAYOUT } from './frameLayout.ts'
import { airLayoutEntries } from './programs.ts'
import { opaqueHazeProgram } from './opaqueHazeWgsl.ts'
import type { AirResources } from './resources.ts'

/** The word of the frame that says the thin water was shaded (`FRAME_LAYOUT`, `hidden.z`), and what is written there. */
const WATER_AT = (FRAME_LAYOUT.at.hidden + 2) * 4
const WATER = new Float32Array([1])

/** The held group's inputs. */
interface HeldHaze {
  over: AirGroups
  flags: GPUTextureView
  depth: GPUTextureView
  noise: GPUTextureView
}

/** Whether the group made over `held` still names the resources of this image. */
function sameInputs(
  held: HeldHaze,
  over: AirGroups,
  flags: GPUTextureView,
  depth: GPUTextureView,
  noise: GPUTextureView,
) {
  return (
    held.over.buffer === over.buffer &&
    held.flags === flags &&
    held.depth === depth &&
    held.noise === noise &&
    sameShadowMaps(held.over.maps, over.maps) &&
    sameCloudShadow(held.over.cloudShadow, over.cloudShadow)
  )
}

/** The haze's pipeline, started now, off the frame (`AtmosphereGpu.swapped` swaps it in). */
function opaqueHazePipeline(
  device: GPUDevice,
  code: string,
  layout: GPUBindGroupLayout,
  failed: (error: unknown) => void,
) {
  const module = device.createShaderModule({ label: 'Trillion3D opaque haze', code })
  return startedFullscreenPipeline(
    device,
    module,
    layout,
    'opaqueHazeMain',
    // The haze is laid over the lit image premultiplied: its light added, what is under it kept by
    // one minus its coverage (the alpha), the image's own alpha, the share of the background left
    // visible, kept the same way.
    [{ format: HDR_FORMAT, blend: { color: OVER, alpha: TRANSMIT } }],
    'Trillion3D opaque haze',
    failed,
  )
}

/** What the haze's group names. */
function hazeResources(
  { tables, sampler, frameBuffer }: AirResources,
  over: AirGroups,
  flags: GPUTextureView,
  depth: GPUTextureView,
  noise: GPUTextureView,
) {
  return {
    air: { buffer: over.buffer },
    transmittance: tables.transmittance.view,
    multiScatter: tables.multiScatter.view,
    sampler,
    frame: { buffer: frameBuffer },
    flags,
    depth,
    noise,
    ...shadowMapResources(over.maps),
    ...cloudShadeResources(over.cloudShadow),
  }
}

/**
 * THE HAZE MARCHED ON THE OPAQUE SURFACES, drawn (`opaqueHazeWgsl.ts`): made only where the shape
 * marches it (`aerialFastOnOpaque` off), its pipeline started now, off the frame. The draw returns
 * whether it drew; nothing before the first image or until the pipeline is compiled. Its group is made
 * again when a resource it names is replaced.
 */
export function createOpaqueHazeDraw(
  device: GPUDevice,
  resources: AirResources,
  groups: () => AirGroups | undefined,
  failed: (error: unknown) => void,
) {
  const { shape, group } = resources
  if (shape.aerial.fastOnOpaque) return undefined
  const program = opaqueHazeProgram(shape)
  const layout = device.createBindGroupLayout({
    entries: airLayoutEntries(program.bindings, GPUShaderStage.FRAGMENT, shape),
  })
  const pipeline = opaqueHazePipeline(device, program.code, layout, failed)
  let held: HeldHaze | undefined
  let bound: GPUBindGroup | undefined
  const { target: attachment, descriptor } = loadedColourTarget('Trillion3D opaque haze')
  return {
    /** Its pipeline, which the atmosphere's work swaps in with its others (`AtmosphereGpu.swapped`). */
    pipeline,
    /** The haze over `hdr`, `width × height` pixels, on the pixels `flags` says a surface drew, at
     *  the depths of `depth`, the march jittered by `noise`; `water`: and on those the thin water was shaded on. */
    draw(
      encoder: GPUCommandEncoder,
      hdr: GPUTextureView,
      flags: GPUTextureView,
      depth: GPUTextureView,
      width: number,
      height: number,
      noise: GPUTextureView,
      water: boolean,
    ) {
      const over = groups()
      if (!over || !pipeline.ready) return
      // The frame, written whole ahead of each image's air (`encode.ts`), holds 0 there.
      if (water) device.queue.writeBuffer(resources.frameBuffer, WATER_AT, WATER)
      const same = held && sameInputs(held, over, flags, depth, noise)
      if (!bound || !same) {
        bound = group(program, layout, hazeResources(resources, over, flags, depth, noise))
        held = { over, flags, depth, noise }
      }
      attachment.view = hdr
      drawFullscreenTriangle(encoder, descriptor, pipeline.get(), bound, width, height)
    },
  }
}
