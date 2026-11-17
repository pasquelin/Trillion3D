import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { ChainedBlendable } from '../../../../sdk-core/src/world/effect/blendables.ts'
import {
  blendableOf,
  type BlendableLocation,
} from '../../../../sdk-core/src/world/material/postProcessMaterial.ts'
import {
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { oncePerSharedDevice } from '../../gpu/core/deviceTenure.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import { zeroImage } from '../../gpu/core/standIns.ts'
import { FULLSCREEN_VERTEX } from '../../gpu/shader/fullscreenTriangle.ts'
import { fullscreenDescriptor, preparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import { POST_MATERIAL_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { CANVAS_FORMAT } from '../../gpu/core/canvasFormat.ts'
import { DEPTH_FORMAT, DISPLAY_FORMAT } from '../../scene/targetFormats.ts'
import { fullscreenDraw } from '../filters/fullscreenDraw.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { CUSTOM_STENCIL_FORMAT } from '../../visibility/markedDepth/markedDepthWgsl.ts'
import { POST_BINDINGS } from './postLayout.ts'
import {
  blendOf,
  exposureScales,
  writePostGiven,
  writePostView,
  type PostViewInput,
} from './postParams.ts'
import { usablePostProgram } from './postProgram.ts'
import { postCopyOnto, postPipelines, postStates, postTargets } from './postMaterialParts.ts'

/** What the material passes of one location are handed (`PostMaterials.apply`). */
export interface PostCall {
  readonly encoder: GPUCommandEncoder
  readonly location: BlendableLocation
  /** The materials of the location, in the order they run (`Blendables.chainAt`). */
  readonly chain: readonly ChainedBlendable[]
  /** The image they read and draw over, of `format`. */
  readonly input: GPUTextureView
  readonly format: GPUTextureFormat
  /** The sizes and the projection of the image (`PostViewInput`). */
  readonly frame: PostViewInput
  /** The lit image, its depth, and the marked depth targets: their stencil where it is allocated (`markedDepth` 3), whether or not an object asked. */
  readonly lit: GPUTextureView
  readonly depth: GPUTextureView
  readonly markedDepth: GPUTextureView | undefined
  readonly customStencil: GPUTextureView | undefined
  readonly stencilAllocated: boolean
  readonly clocks: { time: number; realTime: number }
  /** The pre-exposure of the image (`PreExposure.now`). */
  readonly preExposure: number
  /** The settings (`postProcessPermitStencilTest`, `postProcessPermitBlendModes`). */
  readonly allowStencil: boolean
  readonly allowBlend: boolean
}

/** The copy of the last image of the display chain onto the display image and the canvas it was
 *  presented to, and of a chain's image back into the target it drew over (`postCopy.ts`). */
export const POST_COPY_WGSL = `@group(0) @binding(0) var ppCopySource:texture_2d<f32>;
struct PpCopyOut{@location(0) display:vec4f,@location(1) canvas:vec4f,}
@fragment fn copy(@builtin(position) at:vec4f)->@location(0) vec4f{return textureLoad(ppCopySource,vec2i(at.xy),0);}
@fragment fn copyPresent(@builtin(position) at:vec4f)->PpCopyOut{
 let c=textureLoad(ppCopySource,vec2i(at.xy),0);
 return PpCopyOut(c,c);
}`

/** The stand-ins of the images a frame may not have, once in the device's tenure (`deviceTenure.ts`): a far depth, a zero stencil (`zeroImage`). */
const imageStandIns = oncePerSharedDevice((device: GPUDevice) => ({
  noDepth: zeroImage(device, DEPTH_FORMAT).createView(),
  noStencil: zeroImage(device, CUSTOM_STENCIL_FORMAT).createView(),
}))

/** The device's layout of the pass, its sampler and the stand-ins of the images a frame may not have (`imageStandIns`). */
const deviceKit = oncePerDevice((device: GPUDevice) => {
  const fragment = GPUShaderStage.FRAGMENT
  const layout = device.createBindGroupLayout({
    label: POST_MATERIAL_PASS,
    entries: [
      computeUniformEntry(POST_BINDINGS.view, {}, fragment),
      computeUniformEntry(POST_BINDINGS.given, {}, fragment),
      computeTextureEntry(POST_BINDINGS.input, 'float', '2d', fragment),
      computeTextureEntry(POST_BINDINGS.sceneColor, 'float', '2d', fragment),
      computeTextureEntry(POST_BINDINGS.sceneDepth, 'depth', '2d', fragment),
      computeTextureEntry(POST_BINDINGS.markedDepth, 'depth', '2d', fragment),
      computeTextureEntry(POST_BINDINGS.customStencil, 'uint', '2d', fragment),
      computeSamplerEntry(POST_BINDINGS.sampler, 'filtering', fragment),
    ],
  })
  const copyLayout = device.createBindGroupLayout({
    label: `${POST_MATERIAL_PASS} copy`,
    entries: [computeTextureEntry(0, 'float', '2d', fragment)],
  })
  const copyModule = device.createShaderModule({
    label: `${POST_MATERIAL_PASS} copy`,
    code: wgslProgram(POST_COPY_WGSL, [FULLSCREEN_VERTEX]),
  })
  const targets = [{ format: DISPLAY_FORMAT }]
  return {
    layout,
    copyLayout,
    sampler: postSamplers(device).clamped,
    ...imageStandIns(device),
    copy: preparedPipeline(
      device,
      fullscreenDescriptor(device, copyModule, copyLayout, 'copy', targets, 'copy'),
    ),
    copyPresent: preparedPipeline(
      device,
      fullscreenDescriptor(
        device,
        copyModule,
        copyLayout,
        'copyPresent',
        [...targets, { format: CANVAS_FORMAT }],
        'copy present',
      ),
    ),
  }
})

/** What a call draws with (`applyChain`): the programs' pipelines, the targets, the materials'
 *  states and the full-screen draw. */
type PostParts = {
  readonly pipelineOf: ReturnType<typeof postPipelines>
  readonly targets: ReturnType<typeof postTargets>
  readonly states: ReturnType<typeof postStates>
  readonly draw: ReturnType<typeof fullscreenDraw>
}

/**
 * Draws the materials of `call.chain` over `call.input`, each over what the one before wrote, and
 * returns the image after them, `call.input` itself where none drew; `entries` are all the materials
 * the image holds, whose states are kept. Where the image written is of another size than the one
 * read (`PostViewInput.output`), the first material reads the input and every later one the image
 * the one before wrote, of that size.
 */
function applyChain(
  { pipelineOf, targets, states, draw }: PostParts,
  call: PostCall,
  entries: readonly { readonly material: Material }[],
): GPUTextureView {
  states.keep(entries)
  let frame = call.frame
  const [width, height, extentW, extentH] = frame.output
    ? [frame.output[0], frame.output[1], frame.output[0], frame.output[1]]
    : frame.image
  const pair = targets.of(call.format, extentW, extentH)
  const drawn = new Map<Material, number>()
  let current = call.input
  let written = 0
  for (const { material, weight } of call.chain) {
    const program = usablePostProgram(material)
    if (!program) continue
    const pipeline = pipelineOf(program, call.format).get()
    if (!pipeline) continue
    const place = blendableOf(material)
    const nth = drawn.get(material) ?? 0
    drawn.set(material, nth + 1)
    const state = states.of(material, nth, program.bytes)
    const stencil =
      place.stencilTest &&
      call.allowStencil &&
      call.stencilAllocated &&
      call.location !== 'sceneColorAfterTonemapping'
    writePostView(state.view.words.f, frame, exposureScales(place, call.preExposure))
    writePostGiven(
      state.given.words.u.buffer,
      material,
      place,
      { blend: blendOf(material, place.outputAlpha, call.allowBlend), stencil },
      call.clocks,
      program,
      weight,
    )
    state.view.send()
    state.given.send()
    // The image the material reads is never the one it writes: the first target is the one the input is not.
    const first = pair[0].view(extentW, extentH)
    const target = current === first ? pair[1].view(extentW, extentH) : first
    draw(call.encoder, target, pipeline, states.groupOf(state, call, current), undefined, [
      width,
      height,
    ])
    current = target
    written++
    // The later materials read the image this one wrote.
    if (frame.output)
      frame = { ...frame, image: [width, height, extentW, extentH], output: undefined }
  }
  return written ? current : call.input
}

/**
 * THE POST-PROCESS MATERIALS ON WEBGPU (`material.postProcess`, joined by `world.effects.blendables`): the full-screen passes that draw
 * each material of a location over the image, one after the other, each reading what the one before wrote. A material's program is its
 * graph compiled once (`postProgramOf`) and its pipeline prepared off the frame for the format of the image it draws; until it lands the
 * material is left out and the frame held on it. Two images of the image's format take turns as the targets; nothing is made before the
 * first material draws.
 */
export function createPostMaterials(device: GPUDevice) {
  const kit = deviceKit(device)
  const parts: PostParts = {
    pipelineOf: postPipelines(device, kit.layout),
    targets: postTargets(device),
    states: postStates(device, kit),
    draw: fullscreenDraw(POST_MATERIAL_PASS),
  }
  const { targets, states } = parts
  return joined({
    apply: (call: PostCall, entries: readonly { readonly material: Material }[]) =>
      applyChain(parts, call, entries),
    /** Copies `source`, the image the display chain left, onto the display image and, where given, the canvas it was presented to, over
     *  the first `width × height` pixels. */
    copyOnto: postCopyOnto(device, kit),
    /** Bytes of the targets and uniforms held. */
    get bytes() {
      return targets.bytes + states.bytes
    },
    release: targets.release,
    dispose() {
      targets.release()
      states.dispose()
    },
  })
}

/** A view's post-process materials (`createPostMaterials`). */
export type PostMaterials = ReturnType<typeof createPostMaterials>
