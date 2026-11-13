// The parts of the post-process materials' passes (`postMaterials.ts`): each program's pipelines,
// the pair of targets of each format and extent, the uniforms and group of each material a call
// names, and the copy of the last image onto the display image and the canvas.
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { preparedPipelines } from '../../gpu/core/preparedPipelines.ts'
import { uniformBlock, type UniformBlock } from '../../gpu/core/uniformBlock.ts'
import { drawFullscreenTriangle } from '../../gpu/shader/fullscreenTriangle.ts'
import {
  fullscreenDescriptor,
  preparedPipeline,
  type PreparedPipeline,
} from '../../lighting/deferred/fullscreen.ts'
import { POST_MATERIAL_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { sizedImage } from '../filters/sizedImage.ts'
import { POST_VIEW } from './postLayout.ts'
import type { PostProgram } from './postProgram.ts'
import { POST_MATERIAL_ENTRY } from './postWgsl.ts'

/** What the parts read of the device's kit of the pass (`postMaterials.ts`, `deviceKit`): the
 *  layouts, the sampler, the stand-ins of the images a frame may not have, the copy's pipelines. */
export interface PostKit {
  readonly layout: GPUBindGroupLayout
  readonly copyLayout: GPUBindGroupLayout
  readonly sampler: GPUSampler
  readonly noDepth: GPUTextureView
  readonly noStencil: GPUTextureView
  readonly copy: PreparedPipeline<GPURenderPipeline>
  readonly copyPresent: PreparedPipeline<GPURenderPipeline>
}

/** The pipeline of a program for the format of the image it draws, of the program's one module,
 *  kept while the program is — its graph's (`postProgramOf`) —: an edit's program goes with the
 *  graph it was compiled of. */
export function postPipelines(device: GPUDevice, layout: GPUBindGroupLayout) {
  const formatsOf = (program: PostProgram) => {
    const module = device.createShaderModule({ label: POST_MATERIAL_PASS, code: program.wgsl })
    return preparedPipelines((format: GPUTextureFormat) =>
      preparedPipeline(
        device,
        fullscreenDescriptor(
          device,
          module,
          layout,
          POST_MATERIAL_ENTRY,
          [{ format }],
          POST_MATERIAL_PASS,
        ),
      ),
    )
  }
  const pipelines = new WeakMap<PostProgram, ReturnType<typeof formatsOf>>()
  return (program: PostProgram, format: GPUTextureFormat) =>
    entryOf(pipelines, program, formatsOf).of(format)
}

/** The calls a pair of targets may go unused before another extent's making gives it back. */
const STALE = 16

/** The pair of targets of each format and extent, taking turns: locations that differ in either keep
 *  their own, so none is made again at each image; a pair unused for `STALE` calls (an extent the
 *  image left) is given back when another is made. */
export function postTargets(device: GPUDevice) {
  const images = new Map<string, { pair: ReturnType<typeof sizedImage>[]; used: number }>()
  /** The count of the calls made. */
  let calls = 0
  return {
    /** The pair of `format` at `extentW × extentH`, for one call more. */
    of(format: GPUTextureFormat, extentW: number, extentH: number) {
      calls++
      const key = `${format} ${extentW}x${extentH}`
      let kept = images.get(key)
      if (!kept) {
        for (const [other, old] of images)
          if (calls - old.used > STALE) {
            for (const image of old.pair) image.release()
            images.delete(other)
          }
        const usage = GPUTextureUsage.RENDER_ATTACHMENT
        const label = `${POST_MATERIAL_PASS} ${key}`
        images.set(
          key,
          (kept = {
            pair: [0, 1].map((at) => sizedImage(device, `${label} ${at}`, format, usage)),
            used: calls,
          }),
        )
      }
      kept.used = calls
      return kept.pair
    },
    /** Gives the targets back: no material draws. */
    release() {
      for (const { pair } of images.values()) for (const image of pair) image.release()
      images.clear()
    },
    get bytes() {
      let bytes = 0
      for (const { pair } of images.values()) for (const image of pair) bytes += image.bytes
      return bytes
    },
  }
}

/** What one material keeps for its pass: the frame's uniform and its own, and the group over the images it names. */
export interface MaterialState {
  readonly view: UniformBlock
  given: UniformBlock
  givenBytes: number
  readonly identity: ReturnType<typeof createWebgpuBindIdentity>
  group: GPUBindGroup | undefined
}

/** The images of a call a material's group names beside its uniforms (`PostCall`). */
interface PostImages {
  readonly lit: GPUTextureView
  readonly depth: GPUTextureView
  readonly customDepth: GPUTextureView | undefined
  readonly customStencil: GPUTextureView | undefined
}

/** The group of `state` over `current` and `call`'s images (`kit`'s stand-ins where it has none),
 *  made again where one moved. */
function groupOf(
  device: GPUDevice,
  kit: PostKit,
  state: MaterialState,
  call: PostImages,
  current: GPUTextureView,
) {
  const next = state.identity.next
  next[0] = state.view.buffer
  next[1] = state.given.buffer
  next[2] = current
  next[3] = call.lit
  next[4] = call.depth
  next[5] = call.customDepth
  next[6] = call.customStencil
  // The uniforms and the six images the group names.
  next.length = 7
  if (state.identity.moved() || !state.group)
    state.group = device.createBindGroup({
      label: POST_MATERIAL_PASS,
      layout: kit.layout,
      entries: sequentialEntries([
        { buffer: state.view.buffer },
        { buffer: state.given.buffer },
        current,
        call.lit,
        call.depth,
        call.customDepth ?? kit.noDepth,
        call.customStencil ?? kit.noStencil,
        kit.sampler,
      ]),
    })
  return state.group
}

/** The states of each material, one for every time the call names it: a material added again that
 *  may not be blended draws twice. */
export function postStates(device: GPUDevice, kit: PostKit) {
  const states = new Map<Material, MaterialState[]>()
  const retireState = (state: MaterialState) => {
    retire(device, state.view.buffer)
    retire(device, state.given.buffer)
  }
  return {
    /** The `nth` state of `material`, its own uniform of `bytes`. */
    of(material: Material, nth: number, bytes: number) {
      let list = states.get(material)
      if (!list) states.set(material, (list = []))
      let state = list[nth]
      if (!state)
        list[nth] = state = {
          view: uniformBlock(device, `${POST_MATERIAL_PASS} view`, POST_VIEW.words * 4),
          given: uniformBlock(device, `${POST_MATERIAL_PASS} given`, bytes),
          givenBytes: bytes,
          identity: createWebgpuBindIdentity(),
          group: undefined,
        }
      else if (state.givenBytes !== bytes) {
        // The graph's shape moved the size of its values: another buffer, another group.
        retire(device, state.given.buffer)
        state.given = uniformBlock(device, `${POST_MATERIAL_PASS} given`, bytes)
        state.givenBytes = bytes
        state.identity.clear()
      }
      return state
    },
    /** Lets go of the states of the materials the image no longer holds. */
    keep(alive: readonly { readonly material: Material }[]) {
      if (states.size <= alive.length) return
      for (const [material, list] of states)
        if (!alive.some((entry) => entry.material === material)) {
          for (const state of list) retireState(state)
          states.delete(material)
        }
    },
    groupOf: (state: MaterialState, call: PostImages, current: GPUTextureView) =>
      groupOf(device, kit, state, call, current),
    get bytes() {
      let bytes = 0
      for (const list of states.values())
        for (const state of list) bytes += state.givenBytes + POST_VIEW.words * 4
      return bytes
    },
    dispose() {
      for (const list of states.values()) for (const state of list) retireState(state)
      states.clear()
    },
  }
}

/** What copies `source`, the image the display chain left, onto the display image and, where given,
 *  the canvas it was presented to, over the first `width × height` pixels. */
export function postCopyOnto(device: GPUDevice, kit: PostKit) {
  const copyTarget = { loadOp: 'load', storeOp: 'store' } as GPURenderPassColorAttachment
  const copyCanvas = { loadOp: 'load', storeOp: 'store' } as GPURenderPassColorAttachment
  const copyOnly: GPURenderPassDescriptor = {
    label: POST_MATERIAL_PASS,
    colorAttachments: [copyTarget],
  }
  const copyBoth: GPURenderPassDescriptor = {
    label: POST_MATERIAL_PASS,
    colorAttachments: [copyTarget, copyCanvas],
  }
  const copyGroups = createWebgpuBindIdentity()
  let copyGroup: GPUBindGroup | undefined
  return (
    encoder: GPUCommandEncoder,
    source: GPUTextureView,
    display: GPUTextureView,
    presentation: GPUTextureView | undefined,
    width: number,
    height: number,
  ) => {
    const pipeline = (presentation ? kit.copyPresent : kit.copy).get()
    if (!pipeline) return
    copyGroups.next[0] = source
    if (copyGroups.moved() || !copyGroup)
      copyGroup = device.createBindGroup({
        layout: kit.copyLayout,
        entries: sequentialEntries([source]),
      })
    copyTarget.view = display
    copyCanvas.view = presentation as GPUTextureView
    drawFullscreenTriangle(
      encoder,
      presentation ? copyBoth : copyOnly,
      pipeline,
      copyGroup,
      width,
      height,
    )
  }
}
