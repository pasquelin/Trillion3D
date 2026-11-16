import { retire } from '../../gpu/core/frameRetire.ts'
import { drawFullscreenTriangle } from '../../gpu/shader/fullscreenTriangle.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  namedEntries,
} from '../../gpu/core/computeBindings.ts'
import { VOLUMETRIC_LIGHT_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import type { SurfaceBuffer } from '../../materials/surface/surfaceBuffer.ts'
import { volumetricLightmapLayoutEntries } from '../volumetricLightmap/textures.ts'
import type { VolumetricLightmapGpu } from '../../modules/bakedLight/engine.ts'
import { DEFERRED_BINDINGS } from './bindings.ts'
import { clearedColourTarget, fullscreenDescriptor, preparedPipeline } from './fullscreen.ts'
import { createPassGroup } from './passGroup.ts'
import {
  VOLUMETRIC_LIGHT_ENTRY,
  VOLUMETRIC_LIGHT_FIRST,
  VOLUMETRIC_LIGHT_FORMAT,
  VOLUMETRIC_LIGHT_WGSL,
} from './volumetricLightWgsl.ts'

/** `GPUShaderStage.FRAGMENT`, written in the clear: the layouts are also read from Node. */
const fragment = 2

/** The surface's layers and depth the pass reads, the view, and the lightmap's resources. */
const layoutEntries = (): GPUBindGroupLayoutEntry[] => [
  computeTextureEntry(DEFERRED_BINDINGS.colours, 'unfilterable-float', '2d-array', fragment),
  computeTextureEntry(DEFERRED_BINDINGS.words, 'uint', '2d-array', fragment),
  computeTextureEntry(DEFERRED_BINDINGS.depth, 'depth', '2d', fragment),
  computeBufferEntry(DEFERRED_BINDINGS.view, 'uniform', fragment),
  ...volumetricLightmapLayoutEntries(VOLUMETRIC_LIGHT_FIRST, fragment),
]

/** The pass's pipeline, its compile begun now, off the frame, no frame held for it: the baked light's
 *  programs ask it before the session's first image and start it after (`lightmapProgramsReady`). */
function lightPipeline(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  failed: (error: unknown) => void,
) {
  const module = device.createShaderModule({
    label: VOLUMETRIC_LIGHT_PASS,
    code: wgslModule(VOLUMETRIC_LIGHT_WGSL),
  })
  const pipeline = preparedPipeline(
    device,
    fullscreenDescriptor(
      device,
      module,
      layout,
      VOLUMETRIC_LIGHT_ENTRY,
      [{ format: VOLUMETRIC_LIGHT_FORMAT }],
      VOLUMETRIC_LIGHT_PASS,
    ),
  )
  pipeline.prepare().catch(failed)
  return pipeline
}

/** The texture the light is left in. */
function lightTarget(device: GPUDevice, width: number, height: number) {
  return device.createTexture({
    label: 'Trillion3D volumetric lightmap light',
    size: [width, height],
    format: VOLUMETRIC_LIGHT_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
}

/** The pass's target, made for the image's size, kept while the size holds and made again when it
 *  changes, the one replaced retired with the image that may still name it. */
function sizedTarget(device: GPUDevice) {
  let target: GPUTexture | undefined, view: GPUTextureView | undefined
  return {
    /** The target's view for `width` × `height` pixels. */
    of(width: number, height: number) {
      if (!target || target.width !== width || target.height !== height) {
        if (target) retire(device, target)
        target = lightTarget(device, width, height)
        view = target.createView()
      }
      return view!
    },
    /** Gives the target back, retired with the image that may still name it. */
    retired() {
      if (target) retire(device, target)
      target = view = undefined
    },
    /** Gives the target back, destroyed at once. */
    destroyed() {
      target?.destroy()
      target = view = undefined
    },
  }
}

/**
 * The pass that leaves the volumetric lightmap's light on the pixels (`VOLUMETRIC_LIGHT_WGSL`): its
 * pipeline compiled off the frame (`preparedPipeline`), one of the baked light's programs, which no
 * image reads the lightmap without (`../../modules/bakedLight/frame.ts`); its target
 * made for the image's size, kept while the size holds and made again when it changes; its group made
 * again when a resource it names is replaced. A frame that finds the pipeline not compiled gets no
 * light from the lightmap. `view` is the lighting's view uniform.
 */
export function createVolumetricLightPass(
  device: GPUDevice,
  view: GPUBuffer,
  failed: (error: unknown) => void,
) {
  const layout = device.createBindGroupLayout({ entries: layoutEntries() })
  const pipeline = lightPipeline(device, layout, failed)
  const group = createPassGroup(device, layout)
  const { target: attachment, descriptor } = clearedColourTarget(VOLUMETRIC_LIGHT_PASS)
  /** What the group is made of, named again at each draw: allocates nothing. */
  const named: unknown[] = [undefined, undefined, undefined]
  const target = sizedTarget(device)
  return {
    /** Whether the pipeline is compiled. */
    get ready() {
      return pipeline.ready
    },
    /** The pipeline, which the baked light's programs ask or start with the others as one set. */
    pipeline,
    /** Leaves the light of `lightmap` on the `width` × `height` pixels of `surface` (seen from `depth`) and
     *  returns the texture it left it in, the indirect pass's. */
    draw(
      encoder: GPUCommandEncoder,
      surface: SurfaceBuffer,
      depth: GPUTextureView,
      lightmap: VolumetricLightmapGpu,
      width: number,
      height: number,
    ) {
      const targetView = target.of(width, height)
      const [colours, words] = surface.stores()
      named[0] = surface
      named[1] = depth
      named[2] = lightmap
      const bound = group.get(named, () => [
        ...namedEntries(DEFERRED_BINDINGS, { colours, words, depth, view: { buffer: view } }),
        ...lightmap.entries(VOLUMETRIC_LIGHT_FIRST),
      ])
      attachment.view = targetView
      drawFullscreenTriangle(encoder, descriptor, pipeline.get(), bound, width, height)
      return targetView
    },
    /** Gives back the target and the group that names it, the target retired with the image that may still name it,
     *  the pipeline kept: the next draw makes them again. */
    releaseTarget() {
      group.release()
      named.fill(undefined)
      target.retired()
      attachment.view = undefined as unknown as GPUTextureView
    },
    release() {
      group.release()
      target.destroyed()
    },
  }
}
