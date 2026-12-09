import { storageTexture } from '../../gpu/core/storageTexture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { perViewLayers, type LayerRoom } from '../../gpu/core/layerRoom.ts'
import { oncePerDevice, oncePerDeviceKey } from '../../gpu/core/oncePerDevice.ts'
import { arrayView, layerView } from '../../gpu/core/textureViews.ts'
import { CAPSULE_BLENDS } from './bodyShadows/frame.ts'
import type { SelfShadowRect } from './firstPerson/selfShadowWindow.ts'
import { fullscreenDescriptor, preparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { loadedColourTarget } from '../../gpu/core/passTargets.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** The masks a local light's extra shadow is taken into: the one-pass projection's capsule layers (`r8unorm`) and the per-light path's masks (`rgba8unorm`). */
export type LocalMaskFormat = 'r8unorm' | 'rgba8unorm'

/** What one kind of extra shadow gives the merge: labels, the fragment module (made by the caller from its listed program) and its entry, and the binding of a surface flags texture (`uint`) the program reads beside the layer at binding 0, if any. */
export interface LocalMaskMergeSpec {
  label: string
  passLabel: string
  entry: string
  module: (device: GPUDevice) => GPUShaderModule
  flagsBinding?: number
}

/** The shadows of the local lights at the drawn size, a layer a light: the storage the kernel writes and a view of each layer the merge reads. */
export interface LocalMaskLayers extends LayerRoom {
  texture: GPUTexture
  storage: GPUTextureView
  layers: GPUTextureView[]
  /** The distances of the nearest blockers, a layer a light as well, where a denoiser asked for them. */
  hits?: { texture: GPUTexture; storage: GPUTextureView; layers: GPUTextureView[] }
}

/**
 * THE SHARED MERGE OF A LOCAL LIGHT'S EXTRA SHADOW (the first-person self shadow, the ray traced shadow): a texture of one layer a light at the drawn size
 * (`layersFor`, one a view and made for the most lights asked in the last `IDLE_KEEP_IMAGES` images so that runs of different counts do not remake it by turns, `release` lets a view's go) and the pass that takes a
 * layer into the light's mask (`merge`): the fragment program writes the square root of the shadow and the pipeline's blend (`CAPSULE_BLENDS.attenuation`)
 * keeps the minimum of that and what the mask holds, over a rectangle.
 */
export function localMaskMerge(spec: LocalMaskMergeSpec) {
  const shader = mergeShader(spec)
  const pipelineOf = mergePipelines(spec, shader)
  /** The merge's bind group of each layer view (it goes with the layer), kept while the flags view it reads is the same. */
  const groups = new WeakMap<GPUTextureView, { flags?: GPUTextureView; bind: GPUBindGroup }>()
  // Its target is the last session's between two merges: put back at every close.
  const { target: attachment, descriptor: passDescriptor } = frameRecord(
    loadedColourTarget(spec.passLabel),
  )
  const views = maskLayerViews(spec)
  const release = (gpu: { viewKey?: object }, replaced = false) =>
    views.release(viewKey(gpu), replaced)
  /** Image `frame` is over: the keeping window folds it where no `layersFor` did. */
  const keep = (gpu: { viewKey?: object }, frame: number) => views.keep(viewKey(gpu), frame)

  /** The layers of the view `gpu` for `count` lights at `size`, with the distances of the blockers (`withHits`, kept while the window asks them and dropped when one ends without). They hold the most lights asked in the window of `IDLE_KEEP_IMAGES` images that ends at `frame`: where a window asked for fewer than they hold, they are made again at that. */
  function layersFor(
    gpu: WebgpuPagesRuntime['gpu'],
    device: GPUDevice,
    size: readonly [number, number],
    count: number,
    withHits = false,
    frame = 0,
  ) {
    return views.layers(viewKey(gpu), device, size[0], size[1], count, frame, withHits)
  }

  /** Takes `layer` into the mask `target` (a view of `format`) over `rect`; `flags` is the surface flags view when the spec names its binding. */
  function merge(
    device: GPUDevice,
    encoder: GPUCommandEncoder,
    format: LocalMaskFormat,
    target: GPUTextureView,
    layer: GPUTextureView,
    rect: SelfShadowRect,
    flags?: GPUTextureView,
  ) {
    const pipeline = pipelineOf(device, format).get()
    if (!pipeline) return
    let group = groups.get(layer)
    if (!group || group.flags !== flags) {
      const entries: GPUBindGroupEntry[] = [{ binding: 0, resource: layer }]
      if (spec.flagsBinding !== undefined && flags)
        entries.push({ binding: spec.flagsBinding, resource: flags })
      group = { flags, bind: device.createBindGroup({ layout: shader(device).layout, entries }) }
      groups.set(layer, group)
    }
    attachment.view = target
    const pass = encoder.beginRenderPass(passDescriptor)
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group.bind)
    pass.setScissorRect(rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1])
    pass.draw(3)
    pass.end()
  }

  return { release, keep, layersFor, merge }
}

/** The merge's group layout, a layer and the spec's flags if it names them, and its fragment module, made once a device. */
function mergeShader(spec: LocalMaskMergeSpec) {
  return oncePerDevice((device: GPUDevice) => {
    const entries: GPUBindGroupLayoutEntry[] = [
      {
        binding: 0,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'unfilterable-float' },
      },
    ]
    if (spec.flagsBinding !== undefined)
      entries.push({
        binding: spec.flagsBinding,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'uint' },
      })
    return {
      layout: device.createBindGroupLayout({ label: spec.label, entries }),
      module: spec.module(device),
    }
  })
}

/** The merge's pipeline of each mask format, its blend keeping the minimum of the shadow and the mask. */
function mergePipelines(spec: LocalMaskMergeSpec, shader: ReturnType<typeof mergeShader>) {
  return oncePerDeviceKey((device: GPUDevice, format: LocalMaskFormat) => {
    const { layout, module } = shader(device)
    return preparedPipeline(
      device,
      fullscreenDescriptor(
        device,
        module,
        layout,
        spec.entry,
        [{ format, blend: CAPSULE_BLENDS.attenuation }],
        `${spec.label} ${format}`,
      ),
    ).ask()
  })
}

/** The layers of each view, with the blockers' distances where asked, retired when they are made again. */
function maskLayerViews(spec: LocalMaskMergeSpec) {
  const hitsLabel = `${spec.label} hits`
  return perViewLayers<LocalMaskLayers>({
    make: (room, hits, device, width, height) => ({
      ...layersOf(device, spec.label, width, height, room),
      ...(hits && { hits: layersOf(device, hitsLabel, width, height, room) }),
    }),
    lacks: (have, hits) => hits !== !!have.hits,
    retire(old, replaced) {
      retire(old.device, old.texture, replaced)
      if (old.hits) retire(old.device, old.hits.texture, replaced)
    },
  })
}

/** `count` layers of `width` by `height`: the texture, its storage view and a view of each layer. */
function layersOf(device: GPUDevice, label: string, width: number, height: number, count: number) {
  const texture = storageTexture(device, label, [width, height, count], 'r32float')
  return {
    texture,
    storage: arrayView(texture),
    layers: Array.from({ length: count }, (_, layer) => layerView(texture, layer)),
  }
}
