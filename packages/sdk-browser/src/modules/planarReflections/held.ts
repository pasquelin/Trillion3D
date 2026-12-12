import { drawFullscreenTriangle } from '../../gpu/shader/fullscreenTriangle.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import { uniformBlock } from '../../gpu/core/uniformBlock.ts'
import { groupFor } from '../../gpu/bind/cachedGroup.ts'
import { namedGroups } from '../../gpu/core/encoderUniforms.ts'
import { commitOnSubmit, retire } from '../../gpu/core/frameRetire.ts'
import {
  sizedTexture,
  type SizedTexture,
  type SizedTextureSpec,
} from '../../gpu/core/sizedTexture.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { attachmentUsage } from '../../gpu/core/attachmentTexture.ts'
import type { ResolvedPlanarReflection } from '../../../../sdk-core/src/scene/planarReflection/contracts.ts'
import {
  inputDepsInto,
  inputGroupEntries,
  type ScreenSpaceInputs,
} from '../../lighting/screenSpaceTracing/frame.ts'
import { SCREEN_SPACE_BINDINGS } from '../../lighting/screenSpaceTracing/rayCastWgsl.ts'
import { writeCompositeBlock, writePrefilterBlock, type PrefilterView } from './block.ts'
import type { PlanarPlane } from './mirror.ts'
import type { PlanarPipelines } from './pipelines.ts'
import type { PreparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import type { TranslucencyTargets } from '../../blend/translucency.ts'
import { noLayersImage, prefilterLayers } from './layers.ts'
import {
  PLANAR_COMPOSITE_BINDING,
  PLANAR_COMPOSITE_LAYOUT,
  PLANAR_PREFILTER_LAYOUT,
} from './wgsl.ts'
import { clearedAttachment, loadedAttachment } from '../../gpu/core/passTargets.ts'

/** The passes of a planar reflection, each drawing into one view, kept and their views rewritten by each image: written
 *  out whole, as the passes' label scan reads a descriptor (`passSites.fixture.ts`). */
const planarPasses = () => ({
  prefilterPass: {
    label: 'Trillion3D planar reflection prefilter',
    colorAttachments: [clearedAttachment()] as [GPURenderPassColorAttachment],
  },
  compositePass: {
    label: 'Trillion3D planar reflection composite',
    colorAttachments: [loadedAttachment()] as [GPURenderPassColorAttachment],
  },
})

/** The entries of the prefilter's group: the mirrored view's lit image, its sampler and depth, the block, the layers composed over the
 *  image and the late ones (`input`, written by each image). */
const prefilterEntries = (
  device: GPUDevice,
  input: Record<'lit' | 'depth' | 'layers' | 'lateLayers', GPUTextureView>,
  block: GPUBuffer,
): GPUBindGroupEntry[] => [
  { binding: 0, resource: input.lit },
  { binding: 1, resource: postSamplers(device).clamped },
  { binding: 2, resource: input.depth },
  { binding: 3, resource: { buffer: block } },
  { binding: 4, resource: input.layers },
  { binding: 5, resource: input.lateLayers },
]

/**
 * WHAT A PLANAR REFLECTION HOLDS ON THE GPU: the reflection image its mirrored view's lit image is prefiltered into, the blocks of the prefilter and of the
 * composite, and the bind groups over them. The image is `drawn` once the mirrored view has drawn an image and the prefilter has made it from it.
 */
export function createPlanarGpu(device: GPUDevice) {
  const gpu = {
    device,
    image: undefined as SizedTexture | undefined,
    prefilterBlock: uniformBlock(
      device,
      'Trillion3D planar reflection prefilter block',
      PLANAR_PREFILTER_LAYOUT.words * 4,
    ),
    compositeBlock: uniformBlock(
      device,
      'Trillion3D planar reflection composite block',
      PLANAR_COMPOSITE_LAYOUT.words * 4,
    ),
    groups: namedGroups(),
    /** The projection the mirrored view was drawn with, column-major, which the composite projects the reflection direction by, and the
     *  mirrored camera's world it was drawn from (`drawnFor`). */
    projection: new Float64Array(16),
    world: new Float64Array(16),
    /** The projection and the world of the prefilter last encoded, taken as `projection` and `world` once its encoder is submitted (`commit`). */
    encoded: new Float64Array(16),
    encodedWorld: new Float64Array(16),
    drawn: false,
    /** The image of no layers the prefilter reads where the mirrored view composed none (`prefilterLayers`). */
    noLayers: noLayersImage(device),
    /** What each pass's group depends on, written in place by each image. */
    prefilterDeps: [] as unknown[],
    compositeDeps: [] as unknown[],
    /** What each pass's group binds, written by each image before its group is asked: the entries of a group made again read them. */
    prefilterInput: {
      lit: undefined as unknown as GPUTextureView,
      depth: undefined as unknown as GPUTextureView,
      layers: undefined as unknown as GPUTextureView,
      lateLayers: undefined as unknown as GPUTextureView,
    },
    compositeInput: {
      inputs: undefined as unknown as ScreenSpaceInputs,
      image: undefined as unknown as GPUTextureView,
    },
    prefilterEntries: () => prefilterEntries(device, gpu.prefilterInput, gpu.prefilterBlock.buffer),
    // The image is read through a bilinear sampler in the place of the inputs' nearest one.
    compositeEntries: (): GPUBindGroupEntry[] => [
      ...inputGroupEntries(gpu.compositeInput.inputs, gpu.compositeInput.image).map((entry) =>
        entry.binding === SCREEN_SPACE_BINDINGS.colorSampler
          ? { ...entry, resource: postSamplers(device).clamped }
          : entry,
      ),
      { binding: PLANAR_COMPOSITE_BINDING, resource: { buffer: gpu.compositeBlock.buffer } },
    ],
    ...planarPasses(),
    /** The prefilter's image counted as drawn, with the projection and the world it was drawn with: its encoder submitted. */
    commit() {
      gpu.projection.set(gpu.encoded)
      gpu.world.set(gpu.encodedWorld)
      gpu.drawn = true
    },
  }
  return gpu
}
export type PlanarGpu = ReturnType<typeof createPlanarGpu>

/** `pipeline` once compiled, none while it compiles: a pass skips meanwhile, never asking it — a
 *  mirror added after the first image holds no frame (`createPlanarPipelines`). */
const landedOf = <P>(pipeline: PreparedPipeline<P>) => (pipeline.ready ? pipeline.get() : undefined)

/** What the reflection image is made of, built at its first use: `GPUTextureUsage` is the page's. */
let imageSpec: SizedTextureSpec | undefined
const planarImageSpec = () =>
  (imageSpec ??= {
    label: 'Trillion3D planar reflection image',
    format: HDR_FORMAT,
    usage: attachmentUsage(),
  })

/** The reflection image of `gpu` at `size` pixels, made again where it is not that size (`sizedTexture`); a new image holds nothing
 *  yet. None past the device's texture edge. */
function imageOf(device: GPUDevice, gpu: PlanarGpu, size: readonly [number, number]) {
  const image = sizedTexture(device, gpu.image, size, planarImageSpec())
  if (image !== gpu.image) gpu.drawn = false
  return (gpu.image = image)
}

/**
 * The prefilter, encoded as the mirrored view hands its lit image over: the reflection image of `drawn` pixels made from `lit` (a target of `allocated`
 * pixels), `depth` and the layers the view composed over its image (`translucency`, `prefilterLayers`) by the program of `pipelines`, over the block
 * of `reflection` for the mirrored camera `view`. Nothing while the pipeline compiles or the view hands no depth.
 */
export function encodePlanarPrefilter(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  pipelines: PlanarPipelines,
  gpu: PlanarGpu,
  reflection: ResolvedPlanarReflection,
  plane: PlanarPlane,
  view: PrefilterView,
  lit: GPUTextureView,
  depth: GPUTextureView | undefined,
  drawn: readonly number[],
  allocated: readonly number[],
  translucency: TranslucencyTargets | undefined,
) {
  const pipeline = landedOf(pipelines.prefilter)
  if (!pipeline || !depth) return
  const image = imageOf(device, gpu, drawn as readonly [number, number])
  if (!image) return
  writePrefilterBlock(gpu.prefilterBlock.words.f, reflection, plane, view, drawn, allocated)
  const [layers, lateLayers] = prefilterLayers(
    gpu.noLayers.view,
    gpu.prefilterBlock.words.f,
    translucency,
    drawn,
    allocated,
  )
  gpu.prefilterBlock.send()
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const deps = gpu.prefilterDeps
  deps[0] = lit
  deps[1] = depth
  deps[2] = gpu.prefilterBlock.buffer
  deps[3] = layers
  deps[4] = lateLayers
  if (deps.length !== 5) deps.length = 5
  gpu.prefilterInput.lit = lit
  gpu.prefilterInput.depth = depth
  gpu.prefilterInput.layers = layers
  gpu.prefilterInput.lateLayers = lateLayers
  const group = groupFor(
    device,
    gpu.groups,
    'prefilter',
    pipelines.layouts.prefilter,
    deps,
    gpu.prefilterEntries,
  )
  const pass = gpu.prefilterPass
  pass.colorAttachments[0].view = image.view
  drawFullscreenTriangle(encoder, pass, pipeline, group)
  // The image counts as drawn, with the projection and the world it was drawn with, once the encoder that writes it is submitted: a dropped
  // encoder leaves the image unwritten and them as they were.
  gpu.encoded.set(view.projection)
  gpu.encodedWorld.set(view.world)
  commitOnSubmit(encoder, gpu.commit)
}

/** Whether `gpu` holds an image drawn from the mirrored camera's world `world` (column-major): the composite projects the main view's camera
 *  reflected, so an image drawn from another — the mirrored view not drawn again this image — would lay the reflection where it is not;
 *  nothing is laid then. */
export function drawnFor(gpu: Pick<PlanarGpu, 'drawn' | 'world'>, world: ArrayLike<number>) {
  if (!gpu.drawn) return false
  for (let k = 0; k < 16; k++) if (gpu.world[k] !== world[k]) return false
  return true
}

/**
 * The composite, encoded over layer `target` (a 2D view of the first layer of the reflection target) of the main view: the reflection image read by
 * every pixel of the frame `inputs` describes, laid over what the target holds (`blend`: where the rays' share is, or where the environment already
 * is). Nothing while the pipeline compiles or the image holds no view yet.
 */
export function encodePlanarComposite(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  pipelines: PlanarPipelines,
  gpu: PlanarGpu,
  reflection: ResolvedPlanarReflection,
  plane: PlanarPlane,
  inputs: ScreenSpaceInputs,
  target: GPUTextureView,
  blend: 'scene' | 'screen',
) {
  const pipeline = landedOf(pipelines.composite[blend])
  const image = gpu.image
  if (!pipeline || !image || !gpu.drawn) return
  writeCompositeBlock(gpu.compositeBlock.words.f, reflection, plane, gpu.projection)
  gpu.compositeBlock.send()
  gpu.compositeInput.inputs = inputs
  gpu.compositeInput.image = image.view
  const group = groupFor(
    device,
    gpu.groups,
    'composite',
    pipelines.layouts.composite,
    composedDeps(gpu, inputs, image.view),
    gpu.compositeEntries,
  )
  const pass = gpu.compositePass
  pass.colorAttachments[0].view = target
  drawFullscreenTriangle(encoder, pass, pipeline, group)
}

/** What the composite's group depends on: the inputs and the reflection image (`inputDepsInto`), then its block. */
function composedDeps(gpu: PlanarGpu, inputs: ScreenSpaceInputs, image: GPUTextureView) {
  const deps = inputDepsInto(gpu.compositeDeps, inputs, image)
  deps.push(gpu.compositeBlock.buffer)
  return deps
}

/** Frees what `gpu` holds, retired with the frame whose commands may still name it; at once where the session is gone (`ended`: no frame will run to drain the retired). */
export function destroyPlanarGpu(gpu: PlanarGpu, ended = false) {
  if (gpu.image) retire(gpu.device, gpu.image.texture, ended)
  retire(gpu.device, gpu.prefilterBlock.buffer, ended)
  retire(gpu.device, gpu.compositeBlock.buffer, ended)
  retire(gpu.device, gpu.noLayers.texture, ended)
}
