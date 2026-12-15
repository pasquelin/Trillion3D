import { retire } from '../../../gpu/core/frameRetire.ts'
import { allocPyramid, pyramidLayout, type Pyramid } from './pyramid.ts'
import { HIZ_SLOT_WORDS, HIZ_UNI } from './uniforms.ts'
import { HIZ_LEVELS_FRONT_WORD, HIZ_LEVELS_PLANES_WORD } from './levelsUniform.ts'
import type { UniformSlots } from '../../../session/memory/pools.ts'
import { writeChangedSlots } from '../../../gpu/core/writeChanged.ts'
import {
  hizSceneDepthPipelines,
  type createHizPipelines,
  type createHizWorkPipelines,
} from './pipelines.ts'
import type { HizWorkSource } from './workDepthSource.ts'
import { VIS_UNIFORM_BYTES } from '../../../gpu/bind/bindLayout.ts'
import type { WebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import type { GpuHiz } from './types.ts'
import { sequentialEntries } from '../../../gpu/core/computeBindings.ts'
import type { OpenPass } from '../../../gpu/core/lazyComputePass.ts'

export type HizPipelines = NonNullable<Awaited<ReturnType<typeof createHizPipelines>>>
export type HizWorkPipelines = NonNullable<Awaited<ReturnType<typeof createHizWorkPipelines>>>

/** What the Hi-Z's methods share (`factory.ts`, here): its kernels, its buffers, and the
 *  drawn view's pyramid `at` and its bind group. */
export type HizState = HizPipelines & {
  device: GPUDevice
  level0Usage: number
  uniforms: GPUBuffer
  /** The uniform's slots (`hizUniformSlots`): their stride, offsets and the words they hold. */
  slots: UniformSlots
  /** Every word the kernels read: the drawn pyramid's build passes from word zero
   *  (`hizBuildWords`). */
  image: Uint32Array<ArrayBuffer>
  /** The drawn pyramid's levels uniform (`hizLevelWords`), which the readers of the whole depth
   *  bind (`GpuHiz.depth`). */
  levelTable: GPUBuffer
  buffers: GPUBuffer[]
  disposed: boolean
  /** The drawn view's pyramid; another view keeps its own while this one is drawn (`swap`). */
  at: Pyramid | undefined
  bindGroup: GPUBindGroup | undefined
  /** The image's own build over the visibility buffer (`encodeFromWork`): its kernels, and the group
   *  of the buffer's resources with the identity that tells when one moved. */
  work: HizWorkPipelines
  source: { identity: WebgpuBindIdentity; group: GPUBindGroup | undefined }
  /** The build over the scene's depth (`encodeFromDepth`): the group of the depth it was made
   *  for, made again where the depth moved. */
  scene: { depth: GPUTextureView | undefined; group: GPUBindGroup | undefined }
}

/** The drawn pyramid's bind group, made with the pyramid, never per swap: its own views and the
 *  Hi-Z's uniform, which lives as long as the Hi-Z. */
export function bindHiz(h: HizState) {
  const { at } = h
  if (!at) return void (h.bindGroup = undefined)
  at.group ??= h.device.createBindGroup({
    layout: h.layout,
    entries: sequentialEntries([
      at.pyramidView,
      at.depthView,
      { buffer: h.uniforms, size: HIZ_SLOT_WORDS * 4 },
    ]),
  })
  h.bindGroup = at.group
}

/** Installs `next` as the drawn pyramid: bound, its build words written, its size published. */
export function installHiz(h: HizState, gpu: GpuHiz, next: Pyramid | undefined) {
  h.at = next
  bindHiz(h)
  gpu.width = next?.width ?? 0
  gpu.height = next?.height ?? 0
  if (!next) return
  sendHizBuild(h, next)
  gpu.level0 = next.level0
  gpu.level0View = next.level0View
}

/** The drawn pyramid's build words, from word zero: of each pass's slot, the words its struct
 *  holds that changed go up, as a whole compare at 256 bytes sends them; and its levels uniform.
 *  Both carry its front word (`Pyramid.frontWritten`): the first pass's, which reads level 0, and
 *  its planes word (`Pyramid.planes`). */
function sendHizBuild(h: HizState, { drawn, frontWritten, planes }: Pyramid) {
  const front = frontWritten ? 1 : 0,
    kept = planes ? 1 : 0
  h.image.set(drawn.words, 0)
  h.image[HIZ_UNI.at.front] = front
  h.image[HIZ_UNI.at.planes] = kept
  writeChangedSlots(h.device, h.uniforms, h.image, h.slots, 0, drawn.passes.length)
  drawn.levelWords[HIZ_LEVELS_FRONT_WORD] = front
  drawn.levelWords[HIZ_LEVELS_PLANES_WORD] = kept
  h.device.queue.writeBuffer(h.levelTable, 0, drawn.levelWords)
}

/** The `drawnWidth × drawnHeight` the image draws in level 0 (`GpuHiz.extent`). */
export function hizExtent(h: HizState, drawnWidth: number, drawnHeight: number) {
  const { at } = h
  if (h.disposed || !at) return
  // Never past level 0: a pyramid still at another view's size is resized before it draws.
  const w = Math.min(at.width, drawnWidth),
    hh = Math.min(at.height, drawnHeight)
  if (at.drawn.width === w && at.drawn.height === hh) return
  at.drawn = pyramidLayout(w, hh, h.slots)
  sendHizBuild(h, at)
}

/** The drawn view's pyramid made again at `width × height` (`GpuHiz.resize`). */
export function hizResize(
  h: HizState,
  gpu: GpuHiz,
  nextDevice: GPUDevice,
  width: number,
  height: number,
) {
  if (h.disposed || !nextDevice || width < 1 || height < 1) return false
  if (width === gpu.width && height === gpu.height && h.at) return true
  try {
    // The drawn view's pyramid is replaced; another view's, held aside, is not touched.
    if (h.at) retire(h.device, h.at)
    installHiz(h, gpu, allocPyramid(h.device, h.level0Usage, width, height, h.slots))
    return true
  } catch {
    return false
  }
}

/** The drawn pyramid's front layer (`GpuHiz.front`), folded exactly while `wanted`: its front
 *  word sent when it moved, so an image that does not write it folds the opaque depth alone. */
export function hizFront(h: HizState, wanted: boolean) {
  const { at } = h
  if (h.disposed || !at) return undefined
  if (at.frontWritten !== wanted) {
    at.frontWritten = wanted
    sendHizBuild(h, at)
  }
  return wanted ? at.frontView : undefined
}

/** The drawn pyramid's nearest layer kept as the planes' corners while `wanted` (`GpuHiz.planes`),
 *  its planes word sent when it moved: else it holds the closest depth of each texel's centre. */
export function hizPlanes(h: HizState, wanted: boolean) {
  const { at } = h
  if (h.disposed || !at || at.planes === wanted) return
  at.planes = wanted
  sendHizBuild(h, at)
}

/** The image's own build's groups: the drawn pyramid's (made with it) and the visibility buffer's
 *  (made again when one of its resources moved), the second bound; returns the first. */
export function bindWork(h: HizState, at: Pyramid, source: HizWorkSource) {
  const { source: held } = h
  const next = held.identity.next
  next[0] = source.work
  next[1] = source.uniform
  next[2] = source.hardwareDepth
  next.length = 3
  if (held.identity.moved() || !held.group)
    held.group = h.device.createBindGroup({
      layout: h.work.sourceLayout,
      entries: sequentialEntries([
        { buffer: source.work },
        { buffer: source.uniform, size: VIS_UNIFORM_BYTES },
        ...(source.hardwareDepth ? [source.hardwareDepth] : []),
      ]),
    })
  return (at.workGroup ??= h.device.createBindGroup({
    layout: h.work.layout,
    entries: sequentialEntries([
      at.pyramidView,
      at.level0View,
      { buffer: h.uniforms, size: HIZ_SLOT_WORDS * 4 },
      at.frontView,
    ]),
  }))
}

/** The build over the scene's depth `depth`'s groups (`encodeFromDepth`): the drawn pyramid's with
 *  level 0 written (made with it) and the depth's (made again where the depth moved), the second
 *  bound; returns the first. */
export function bindSceneDepth(h: HizState, at: Pyramid, open: OpenPass, depth: GPUTextureView) {
  const { layout, sourceLayout } = hizSceneDepthPipelines(h.device)
  const { scene } = h
  if (scene.depth !== depth || !scene.group) {
    scene.group = h.device.createBindGroup({
      layout: sourceLayout,
      entries: sequentialEntries([depth]),
    })
    scene.depth = depth
  }
  open.pass.setBindGroup(1, scene.group)
  return (at.sceneGroup ??= h.device.createBindGroup({
    layout,
    entries: sequentialEntries([
      at.pyramidView,
      at.level0View,
      { buffer: h.uniforms, size: HIZ_SLOT_WORDS * 4 },
      at.frontView,
    ]),
  }))
}
