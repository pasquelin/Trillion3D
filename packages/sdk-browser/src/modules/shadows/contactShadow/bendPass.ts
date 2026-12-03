import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { CENTIMETRES_PER_METRE } from '../../../../../sdk-core/src/page/format.ts'
import type { ContactShadowView } from '../../../../../sdk-core/src/scene/light/contactShadowView.ts'
import {
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import { putVec4 } from '../../../gpu/core/fieldLayout.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { uniformStride } from '../../../session/memory/pools.ts'
import { pagedShadowWriteDepthFromDeviceZ } from '../../../lighting/shadows/pagedShadow/constants.ts'
import {
  BEND_MAX_DISPATCHES,
  BEND_WAVE,
  bendDispatchList,
  createBendDispatchList,
  type BendDispatchList,
} from '../../../lighting/contactShadow/bendDispatches.ts'
import { BEND_OUTPUT_FORMAT, type BendTarget } from '../../../lighting/contactShadow/bendTarget.ts'
import { BEND_BINDING, BEND_ENTRY, BEND_PARAMS, BEND_WGSL } from './bendWgsl.ts'

/** @internal The intensity modes (`contactShadowIntensityMode`), the kernels' pipeline constant: by the surface the ray hit, by the pixel's depth,
 *  the casting intensity everywhere. */
export type BendIntensityMode = 0 | 1 | 2

const LABEL = 'Trillion3D contact shadow (screen-space march)'

/** The kernels of a device: one layout, the dispatch's parameters read at a dynamic offset, and a
 *  kernel a mode on it, compiled off the frame — a group over one output serves every mode and
 *  every dispatch. */
const kernelsOf = oncePerDevice((device: GPUDevice) => {
  const layout = device.createBindGroupLayout({
    label: LABEL,
    entries: [
      computeUniformEntry(BEND_BINDING.params, {
        hasDynamicOffset: true,
        minBindingSize: BEND_PARAMS.words * 4,
      }),
      computeTextureEntry(BEND_BINDING.depth, 'depth'),
      computeTextureEntry(BEND_BINDING.flags, 'uint'),
      computeStorageTextureEntry(BEND_BINDING.output, BEND_OUTPUT_FORMAT),
    ],
  })
  const pipelineLayout = device.createPipelineLayout({ label: LABEL, bindGroupLayouts: [layout] })
  const module = device.createShaderModule({ label: LABEL, code: BEND_WGSL })
  const stages = [0, 1, 2].map((mode) =>
    preparedComputeStage(
      device,
      pipelineLayout,
      module,
      BEND_ENTRY,
      { INTENSITY_MODE: mode },
      `${LABEL} mode ${mode}`,
    ),
  )
  return { layout, stages }
})

/** The kernels of the three modes as the stages a frame waits for before it runs the screen-space march: one list a device, made once. */
export const bendStages = (device: GPUDevice) => kernelsOf(device).stages

/** The group over one output, kept while the textures it reads and the parameters' buffer stay. */
interface OutputGroup {
  depth: GPUTextureView
  flags: GPUTextureView
  params: GPUBuffer
  group: GPUBindGroup
}

/** The group of each output view: it goes with the view (a session's target let go), never held by the device past it. */
const outputGroups = new WeakMap<GPUTextureView, OutputGroup>()

/** Where a device writes a light's dispatches and their parameters before they are sent:
 *  `BEND_MAX_DISPATCHES` slots of its uniform stride, written over by each light (the queue copies
 *  them at the write). */
const scratchOf = oncePerDevice((device: GPUDevice) => {
  const data = new ArrayBuffer(uniformStride(device.limits) * BEND_MAX_DISPATCHES)
  return {
    floats: new Float32Array(data),
    words: new Int32Array(data),
    list: createBendDispatchList(),
  }
})

/** The group over `inputs`' textures and its target's parameters, for the output `output`: the held
 *  one where it names them, else made again. */
function outputGroup(device: GPUDevice, output: GPUTextureView, inputs: BendInputs) {
  const { params } = inputs.target
  const held = outputGroups.get(output)
  if (held?.depth === inputs.depth && held.flags === inputs.flags && held.params === params)
    return held.group
  const group = device.createBindGroup({
    label: LABEL,
    layout: kernelsOf(device).layout,
    entries: [
      {
        binding: BEND_BINDING.params,
        resource: { buffer: params, offset: 0, size: BEND_PARAMS.words * 4 },
      },
      { binding: BEND_BINDING.depth, resource: inputs.depth },
      { binding: BEND_BINDING.flags, resource: inputs.flags },
      { binding: BEND_BINDING.output, resource: output },
    ],
  })
  outputGroups.set(output, { depth: inputs.depth, flags: inputs.flags, params, group })
  return group
}

/** The dynamic offset a dispatch binds its parameters at, written in place. */
const OFFSET = [0]

const PASS: GPUComputePassDescriptor = { label: LABEL }

/** The settings of the march (`contactShadowMethod` 1): the view's (`ContactShadowView`) with the unit of the fade in metres. */
export interface BendSettings {
  mode: BendIntensityMode
  /** The thickness of a pixel's surface, a share of the depth left to the far plane (`contactShadowSurfaceThickness`). */
  surfaceThickness: number
  /** The depth where the shadow begins to fade from the non-casting intensity to the casting one, and the length of the fade, metres. */
  fadeStart: number
  fadeLength: number
}

/** The march's settings, written again at each read (`bendSettingsOf`): an image's marches read them before the next. */
const settings: BendSettings = { mode: 0, surfaceThickness: 0, fadeStart: 0, fadeLength: 0 }

/** The march's settings from the view's (`ContactShadowView`): the fade's depths in metres, written into one record. */
export function bendSettingsOf(view: ContactShadowView): BendSettings {
  settings.mode = view.contactShadowIntensityMode as BendIntensityMode
  settings.surfaceThickness = view.contactShadowSurfaceThickness
  settings.fadeStart = view.contactShadowIntensityFadeStart / CENTIMETRES_PER_METRE
  settings.fadeLength = view.contactShadowIntensityFadeLength / CENTIMETRES_PER_METRE
  return settings
}

/** What a march reads and writes. */
export interface BendInputs {
  /** The scene's depth, reverse-Z (`texture_depth_2d`), and the surfaces' words (`texture_2d<u32>`, the flags' view). */
  depth: GPUTextureView
  flags: GPUTextureView
  /** The image's array and the layer of it the light's shadow is marched into, 1 where lit: the
   *  layer's slots of the target's parameters are the light's. */
  target: BendTarget
  layer: number
  size: readonly [number, number]
  /** The light's clip position without the divide by w (`bendDispatchList`) and its intensities. */
  projection: readonly [number, number, number, number]
  casting: number
  nonCasting: number
  /** The light in the world, its position (`w` 1) or the unit direction toward it (`w` 0), and its ray as the lit passes fold it
   *  (`DirectLight.contactGi.x`, `writeContactShadow`: a share of the screen's height, or metres where negative). */
  source: readonly [number, number, number, number]
  length: number
  /** The rectangle of the screen the light reaches, inclusive. */
  min: readonly [number, number]
  max: readonly [number, number]
  /** The inverse of the matrix the depth was drawn with, column-major; the camera as one homogeneous point
   *  (`EngineCamera.viewPoint`) and its forward axis with the tangent of half its field (`contactViewOf`). */
  inverseViewProjection: ArrayLike<number>
  camera: ArrayLike<number>
  contact: ArrayLike<number>
  /** The view-to-clip of the camera, column-major, and whether it is a perspective (the words that turn a device depth into a depth). */
  viewToClip: ArrayLike<number>
  perspective: boolean
  settings: BendSettings
}

/** Writes the parameters of each of `list`'s dispatches into `scratch`'s slots of `stride` bytes, from the first. */
function writeBendParams(
  scratch: ReturnType<typeof scratchOf>,
  stride: number,
  list: BendDispatchList,
  inputs: BendInputs,
) {
  const at = BEND_PARAMS.at
  const { floats, words } = scratch
  const { settings } = inputs
  const fadeScale = 1 / settings.fadeLength
  const { dispatches } = list
  for (let k = 0; k < list.count; k++) {
    const dispatch = dispatches[k]!
    const base = (k * stride) / 4
    floats.set(list.light, base + at.light)
    const wave = base + at.wave
    words[wave] = dispatch.offset[0]
    words[wave + 1] = dispatch.offset[1]
    words[wave + 2] = inputs.size[0]
    words[wave + 3] = inputs.size[1]
    putVec4(floats, base + at.tune, settings.surfaceThickness, inputs.length, list.clipW, 0)
    putVec4(
      floats,
      base + at.intensity,
      inputs.casting,
      inputs.nonCasting,
      settings.fadeStart,
      fadeScale,
    )
    pagedShadowWriteDepthFromDeviceZ(
      floats,
      base + at.depthWords,
      inputs.viewToClip,
      inputs.perspective,
    )
    floats.set(inputs.source, base + at.source)
    floats.set(inputs.camera, base + at.camera)
    floats.set(inputs.contact, base + at.contact)
    floats.set(inputs.inverseViewProjection, base + at.inverseViewProjection)
  }
}

/**
 * The screen-space shadow of one light, marched on the GPU into its layer of the image's array (a wavefront march): the dispatches that
 * cover the light's rectangle (`bendDispatchList`), each of the kernel of the intensity mode, in `encoder`, their parameters written into
 * the layer's slots of the target's buffer — a view's own, each light its own slots, so no march of the image writes over another's
 * before the image is submitted. False while the kernel compiles. The shadow is then the light's contact shadow term at each pixel,
 * multiplied into its mask. The waves write every pixel of the rectangle (their rings cover it, `bendWgsl.test.ts`); a pixel past it,
 * which the light does not reach, keeps what the layer held.
 */
export function encodeBendContactShadow(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  inputs: BendInputs,
) {
  const kernel = bendStages(device)[clamp(Math.trunc(inputs.settings.mode) || 0, 0, 2)].get()
  if (!kernel) return false
  const { target, layer } = inputs
  const { stride } = target
  const scratch = scratchOf(device)
  const list = bendDispatchList(
    inputs.projection,
    inputs.size,
    inputs.min,
    inputs.max,
    BEND_WAVE,
    scratch.list,
  )
  const used = list.count
  if (used === 0) return true
  writeBendParams(scratch, stride, list, inputs)
  const first = layer * BEND_MAX_DISPATCHES
  device.queue.writeBuffer(target.params, first * stride, scratch.floats, 0, (used * stride) / 4)
  const pass = encoder.beginComputePass(PASS)
  pass.setPipeline(kernel)
  const group = outputGroup(device, target.layers[layer], inputs)
  for (let k = 0; k < used; k++) {
    const { groups } = list.dispatches[k]!
    OFFSET[0] = (first + k) * stride
    pass.setBindGroup(0, group, OFFSET)
    pass.dispatchWorkgroups(groups[0], groups[1], groups[2])
  }
  pass.end()
  return true
}
