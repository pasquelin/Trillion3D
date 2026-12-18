import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { ComputeRun, dispatchTiled } from '../../gpu/core/lazyComputePass.ts'
import {
  computeStorageTextureEntry,
  computeTextureEntry,
  namedEntries,
} from '../../gpu/core/computeBindings.ts'
import { preparedComputeStage, type ComputeStage } from '../../gpu/core/computeStages.ts'
import { storageTextureDescriptor } from '../../gpu/core/storageTexture.ts'
import { NO_WPO, type WpoSet } from '../../materials/graph/wpoProgram.ts'
import { oncePerDeviceKey } from '../../gpu/core/oncePerDevice.ts'
import { velocityWpo } from './velocityWpo.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import { VELOCITY_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { createLayer } from '../filters/sizedImage.ts'
import { TAA_VIEW_BYTES } from './bindingsWgsl.ts'
import { createTaaFrameState } from './frameState.ts'
import {
  velocityAtlasBound,
  velocityInputEntries,
  velocityInputResources,
  type VelocityInputs,
} from './inputs.ts'
import {
  GRASS_VELOCITY_BINDING,
  HAIR_VELOCITY_BINDINGS,
  SURFACE_VELOCITY_BINDINGS,
  SURFACE_VELOCITY_WGSL,
  surfaceVelocityShader,
} from './surfaceVelocityWgsl.ts'
import { TEXEL_TILE, VECTOR_FORMAT } from './velocityWgsl.ts'
import { uniformBlock, uniformBuffer, type UniformBlock } from '../../gpu/core/uniformBlock.ts'

const PASS: GPUComputePassDescriptor = { label: VELOCITY_PASS }

/**
 * The velocity stage's programs once a device and a set of offsets, compiled off the thread
 * (`PreparedPipeline.ask`, `askVelocityProgram`): the frames are held on those asked, so an image the
 * stage serves is never drawn without its program; one swapped in (`askVelocity`: the flat one, or
 * the displaced one after the session's first image) holds none, the stage drawing with what landed
 * until it lands (`velocityPass`). One
 * module, two pipelines: the stage of an image with no displaced surface and, made only for the
 * images that draw some (`tessellationWanted`), the one that solves their texels' flat points (`DISPLACED`, `deformWgsl.ts`); the strands' patch and the
 * layout of its group are made only where a session may draw strands (`hairPrograms`). A scene
 * whose surfaces' offsets move vertices (`wpo`) has a program that places a pixel's triangle on them, and a layout that binds the
 * records of those surfaces, on the velocity passes' bindings (`velocityWpo`). Each is held by the
 * list of offsets it was made for, weakly — the session's (`GraphRasters.offsets`), which it names
 * from image to image —: an edit that gives the session another list lets this one's program go;
 * the plain one's, of the empty list every session of no offset shares, is the device's.
 */
const velocityPrograms = oncePerDeviceKey((device: GPUDevice, offsets: WpoSet['programs']) =>
  makeProgram(device, velocityWpo(offsets)),
)
/** The stage's programs of `device` and `wpo` (`velocityPrograms`): the flat one, the one for images
 *  that draw displaced surfaces, which the image's tessellation does not wait for (`askVelocity`),
 *  the thin water's patch and the strands'. */
export const velocityProgram = (device: GPUDevice, wpo: WpoSet) =>
  velocityPrograms(device, wpo.programs)

function makeProgram(device: GPUDevice, wpo: WpoSet) {
  const layout = device.createBindGroupLayout({
    label: VELOCITY_PASS,
    entries: [
      ...velocityInputEntries(),
      computeStorageTextureEntry(SURFACE_VELOCITY_BINDINGS.vectors, VECTOR_FORMAT),
    ],
  })
  const pipeline = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const module = device.createShaderModule({
    label: VELOCITY_PASS,
    code: wpo.programs.length ? surfaceVelocityShader(wpo) : SURFACE_VELOCITY_WGSL,
  })
  const stage = (constants?: Record<string, number>) =>
    preparedComputeStage(device, pipeline, module, 'surfaceVelocity', constants, VELOCITY_PASS)
  // The water's velocity patch: the stage's group, then a group of the water's depth.
  const waterLayout = device.createBindGroupLayout({
    label: VELOCITY_PASS,
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.COMPUTE,
        texture: { sampleType: 'depth' },
      },
    ],
  })
  // The hair strands' patch, made at its first ask: a page that draws no strand compiles none of
  // it.
  let hair: ReturnType<typeof hairPrograms> | undefined
  // The grass's patch, made at its first ask: a page that draws no blade compiles none of it.
  let grass: ReturnType<typeof grassPrograms> | undefined
  const water = preparedComputeStage(
    device,
    device.createPipelineLayout({ bindGroupLayouts: [layout, waterLayout] }),
    module,
    'waterVelocity',
    undefined,
    VELOCITY_PASS,
  )
  return {
    layout,
    flat: stage(),
    displaced: stage({ DISPLACED: 1 }),
    water,
    waterLayout,
    /** The strands' patch (`hairPrograms`), made at the first call. */
    hair: () => (hair ??= hairPrograms(device, layout, module)),
    /** The grass's patch (`grassPrograms`), made at the first call. */
    grass: () => (grass ??= grassPrograms(device, layout, module)),
  }
}

/** The hair strands' velocity patch of the stage's `module`: the stage's group (`layout`), then a
 *  group of the strands' samples (`surfaceVelocityShader`), its layout, and a pipeline by the way a
 *  pixel takes its velocity from them (`HairVelocityInputs.type`). */
function hairPrograms(device: GPUDevice, layout: GPUBindGroupLayout, module: GPUShaderModule) {
  const B = HAIR_VELOCITY_BINDINGS
  const visibility = GPUShaderStage.COMPUTE
  const hairLayout = device.createBindGroupLayout({
    label: `${VELOCITY_PASS} hair`,
    entries: [
      { binding: B.depth, visibility, texture: { sampleType: 'unfilterable-float' } },
      { binding: B.rule, visibility, buffer: { type: 'uniform' } },
      { binding: B.coverage, visibility, texture: { sampleType: 'unfilterable-float' } },
      { binding: B.nodeIndex, visibility, texture: { sampleType: 'uint' } },
      { binding: B.nodes, visibility, buffer: { type: 'read-only-storage' } },
    ],
  })
  const hairPipeline = device.createPipelineLayout({ bindGroupLayouts: [layout, hairLayout] })
  const hairStage = (entry: string, constants?: Record<string, number>) =>
    preparedComputeStage(device, hairPipeline, module, entry, constants, VELOCITY_PASS)
  return {
    layout: hairLayout,
    closest: hairStage('hairVelocity'),
    average: hairStage('hairVelocityOfSamples', { HAIR_VELOCITY_MAX: 0 }),
    max: hairStage('hairVelocityOfSamples', { HAIR_VELOCITY_MAX: 1 }),
  }
}

/** The grass's velocity patch of the stage's `module`: the stage's group (`layout`), then a group of
 *  the vectors the blades drew (`grassVelocity`), its layout and its pipeline. */
function grassPrograms(device: GPUDevice, layout: GPUBindGroupLayout, module: GPUShaderModule) {
  const grassLayout = device.createBindGroupLayout({
    label: `${VELOCITY_PASS} grass`,
    entries: [computeTextureEntry(GRASS_VELOCITY_BINDING, 'uint')],
  })
  return {
    layout: grassLayout,
    stage: preparedComputeStage(
      device,
      device.createPipelineLayout({ bindGroupLayouts: [layout, grassLayout] }),
      module,
      'grassVelocity',
      undefined,
      VELOCITY_PASS,
    ),
  }
}

/** Asks the stage's program of `device` — the one for images that draw displaced surfaces where
 *  `displaced` — compiled off the thread. */
export const askVelocityProgram = (device: GPUDevice, displaced: boolean, wpo = NO_WPO) => {
  const programs = velocityProgram(device, wpo)
  programs.water.ask()
  return (displaced ? programs.displaced : programs.flat).ask()
}

/** Asks the hair strands' patch of the stage's program of `device` and `wpo` (`hairPrograms`),
 *  compiled off the thread, the frames held on it as on the stage's own: asked only where a
 *  session may draw strands (`askStrandsVelocity`, by their row of the pass slots), so a page that
 *  draws none makes none of it. */
export function askHairVelocityProgram(device: GPUDevice, wpo = NO_WPO) {
  const hair = velocityProgram(device, wpo).hair()
  hair.closest.ask()
  hair.average.ask()
  hair.max.ask()
}

/** Asks the grass's patch of the stage's program of `device` and `wpo` (`grassPrograms`), compiled
 *  off the thread, the frames held on it: asked only where a session may draw blades
 *  (`askGrassVelocity`, by their row of the pass slots). */
export const askGrassVelocityProgram = (device: GPUDevice, wpo = NO_WPO) =>
  velocityProgram(device, wpo).grass().stage.ask()

/** The uniform the stage reads (`TAA_VIEW`). */
const viewUniform = (device: GPUDevice) =>
  uniformBuffer(device, 'Trillion3D velocity view v1', TAA_VIEW_BYTES)

/** The vectors target: a word a render texel, written by the stage and read by the passes. */
const vectorTarget = (device: GPUDevice) =>
  createLayer(device, (width, height) =>
    storageTextureDescriptor('Trillion3D velocity', { width, height }, VECTOR_FORMAT),
  )

/** Writes into `next` what the stage's group names: the inputs' resources and the vectors `view`. */
function nameVelocityInputs(next: unknown[], inputs: VelocityInputs, view: unknown) {
  next[0] = inputs.depth
  next[1] = inputs.ids
  next[2] = inputs.pages
  next[3] = inputs.worlds
  next[4] = inputs.pool
  next[5] = inputs.positions
  next[6] = inputs.uvs
  next[7] = inputs.normals
  next[9] = view
  next[10] = inputs.material
  next[11] = inputs.frame
  const atlas = velocityAtlasBound(inputs)
  for (let k = 0; k < atlas.length; k++) next[12 + k] = atlas[k]
  next[16] = inputs.sampler
  next[17] = inputs.previous
}

/** What the strands' velocity patch reads (`surfaceVelocityShader`): the nearest strand's depth, the share of a pixel the strands cover, the
 *  pixels' sample lists and the samples; how a pixel takes its velocity from them (`type`, `hairVelocityType`), the share of coverage from which it
 *  writes one (`coverageThreshold`) and the velocity above which its history restarts (`threshold`). */
export interface HairVelocityInputs {
  readonly type: 'closest' | 'average' | 'max'
  readonly coverageThreshold: number
  readonly threshold: number
  readonly depth: GPUTextureView
  readonly coverageMap: GPUTextureView
  readonly nodeIndex: GPUTextureView
  readonly nodes: GPUBuffer
}

/** The strands' resources their group names (`hairPatch`), a field each of `HairVelocityInputs`:
 *  the one list every step of the copy below reads. */
const HAIR_NAMED = ['depth', 'coverageMap', 'nodeIndex', 'nodes'] as const

/** What the strands' group was made for, copied from the caller's record (`rememberHair`). */
type HairNamed = { -readonly [K in (typeof HAIR_NAMED)[number]]?: HairVelocityInputs[K] }

/** Whether `hair` names resources other than the ones `over` holds. Allocation-free. */
function hairMoved(over: HairNamed, hair: HairVelocityInputs) {
  for (let k = 0; k < HAIR_NAMED.length; k++)
    if (over[HAIR_NAMED[k]!] !== hair[HAIR_NAMED[k]!]) return true
  return false
}

/** `over` holds the resources `hair` names, none without it (`forgetHair`). Allocation-free. */
function rememberHair(over: HairNamed, hair?: HairVelocityInputs) {
  const into = over as Record<string, unknown>
  for (let k = 0; k < HAIR_NAMED.length; k++) into[HAIR_NAMED[k]!] = hair?.[HAIR_NAMED[k]!]
}

/** `over` holds no resource. */
const forgetHair = (over: HairNamed) => rememberHair(over)

/** `stage`'s pipeline where it landed, none while it compiles: a compile in flight is read, never
 *  asked again — whoever started it said whether the frames wait for it (`askVelocity`: asked, or
 *  swapped in with no frame held, `programSwapped`) —, and one nothing started is asked
 *  (`PreparedPipeline.get`). */
const landedStage = (stage: ComputeStage & { readonly pending: boolean }) =>
  stage.pending ? undefined : stage.get()

/** A patch pass (the water's, the hair strands') over the `last` render grid: the stage's `group`, then the patch's own. */
function dispatchPatch(
  steps: ComputeRun,
  pipeline: GPUComputePipeline | undefined,
  group: GPUBindGroup,
  depthGroup: GPUBindGroup,
  last: readonly number[],
) {
  if (pipeline)
    steps.tiled(PASS, pipeline, group, last[0], last[1], TEXEL_TILE, TEXEL_TILE, depthGroup)
}

/** The hair strands' patch of the vectors (`encodeHair`): their rule, made by the first image
 *  that patches them — a view that draws no strand holds none —, the group of their samples kept
 *  for what it names — made again where it moved —, given back with the stage (`destroy`). What
 *  the group names is copied (`over`): the caller's inputs are a record it writes in place. */
function hairPatch(device: GPUDevice, { hair: programsOf }: ReturnType<typeof velocityProgram>) {
  let rule: UniformBlock | undefined
  let samples: GPUBindGroup | undefined
  const over: HairNamed = {}
  return {
    encode(
      steps: ComputeRun,
      hair: HairVelocityInputs,
      group: GPUBindGroup,
      last: readonly number[],
    ) {
      const programs = programsOf()
      rule ??= uniformBlock(device, 'Trillion3D hair velocity rule', 16)
      rule.words.f[0] = hair.coverageThreshold
      rule.words.f[1] = hair.threshold / (2 * Math.max(last[0], last[1]))
      rule.send()
      if (!samples || hairMoved(over, hair)) {
        samples = device.createBindGroup({
          layout: programs.layout,
          entries: [
            { binding: HAIR_VELOCITY_BINDINGS.depth, resource: hair.depth },
            { binding: HAIR_VELOCITY_BINDINGS.rule, resource: { buffer: rule.buffer } },
            { binding: HAIR_VELOCITY_BINDINGS.coverage, resource: hair.coverageMap },
            { binding: HAIR_VELOCITY_BINDINGS.nodeIndex, resource: hair.nodeIndex },
            { binding: HAIR_VELOCITY_BINDINGS.nodes, resource: { buffer: hair.nodes } },
          ],
        })
        rememberHair(over, hair)
      }
      dispatchPatch(steps, landedStage(programs[hair.type]), group, samples!, last)
    },
    forget() {
      samples = undefined
      forgetHair(over)
    },
    destroy: () => rule?.buffer.destroy(),
  }
}

/** The grass's patch of the vectors (`Velocity.drawGrass`): the group of the vectors the blades
 *  drew, kept for the view it names — made again where it moved. None while its program compiles
 *  (`landedStage`): the blades' texels keep the stage's vectors meanwhile, the camera's alone at
 *  their depth. */
function grassPatch(device: GPUDevice, { grass }: ReturnType<typeof velocityProgram>) {
  let vectorsGroup: GPUBindGroup | undefined, vectorsOver: GPUTextureView | undefined
  return {
    encode(
      compute: GPUComputePassEncoder,
      vectors: GPUTextureView,
      group: GPUBindGroup,
      render: readonly number[],
    ) {
      const programs = grass()
      const pipeline = landedStage(programs.stage)
      if (!pipeline) return
      if (vectorsOver !== vectors || !vectorsGroup) {
        vectorsGroup = device.createBindGroup({
          layout: programs.layout,
          entries: [{ binding: GRASS_VELOCITY_BINDING, resource: vectors }],
        })
        vectorsOver = vectors
      }
      dispatchTiled(
        compute,
        pipeline,
        group,
        render[0],
        render[1],
        TEXEL_TILE,
        TEXEL_TILE,
        vectorsGroup,
      )
    },
    forget: () => void (vectorsGroup = vectorsOver = undefined),
  }
}

/** The thin water's patch of the vectors (`encodeWater`): the group of its depth, kept for
 *  the view it names — made again where the depth moved. None while its program compiles
 *  (`landedStage`): the water's texels keep the surfaces' own vectors meanwhile. */
function waterPatch(device: GPUDevice, { water, waterLayout }: ReturnType<typeof velocityProgram>) {
  let depthGroup: GPUBindGroup | undefined, depthOver: GPUTextureView | undefined
  return {
    encode(
      steps: ComputeRun,
      waterDepth: GPUTextureView,
      group: GPUBindGroup,
      last: readonly number[],
    ) {
      if (depthOver !== waterDepth || !depthGroup) {
        depthGroup = device.createBindGroup({
          layout: waterLayout,
          entries: [{ binding: 0, resource: waterDepth }],
        })
        depthOver = waterDepth
      }
      dispatchPatch(steps, landedStage(water), group, depthGroup, last)
    },
    forget: () => void (depthGroup = depthOver = undefined),
  }
}

/** The stage's group over `inputs` and the vectors target `target`, made where what it names moved. */
function velocityGroup(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  inputs: VelocityInputs,
  uniform: GPUBuffer,
  target: ReturnType<typeof vectorTarget>,
) {
  return device.createBindGroup({
    layout,
    entries: namedEntries(SURFACE_VELOCITY_BINDINGS, {
      ...velocityInputResources(inputs, uniform),
      vectors: target.view!,
    }),
  })
}

/** The stage's pass over the vectors target `target`: its group, made again where what it names
 *  moved, and the dispatch over a `render` grid by the program the image asks where it landed. An
 *  image drawn flat while the flat program is swapped in (`programSwapped`, no frame waiting for it)
 *  is drawn by the one the pass drew with last (`drew`), which the flat one replaces once it landed:
 *  the displaced one places a flat-drawn texel as the flat one does, its flat point being itself
 *  (`flatPoint`, `deformWgsl.ts`). */
function velocityPass(
  device: GPUDevice,
  target: ReturnType<typeof vectorTarget>,
  uniform: GPUBuffer,
  wpo: WpoSet,
) {
  const programs = velocityProgram(device, wpo)
  const pass: PassState = {
    ...{ device, target, uniform, programs, identity: createWebgpuBindIdentity() },
    ...{ group: undefined, last: undefined, drew: undefined, grass: undefined },
    waters: waterPatch(device, programs),
    hairs: hairPatch(device, programs),
    grasses: grassPatch(device, programs),
  }
  return {
    encode(
      encoder: GPUCommandEncoder,
      inputs: VelocityInputs,
      render: readonly number[],
      tessellated: boolean,
    ) {
      return encodeVelocityPass(pass, encoder, inputs, render, tessellated)
    },
    /** The vectors of the texels the thin water covers (its depth `waterDepth` nearer than the
     *  stage's own), rewritten as the camera's alone at the water's depth. None before the stage ran
     *  this image. */
    encodeWater(steps: ComputeRun, waterDepth: GPUTextureView) {
      if (pass.group && pass.last) pass.waters.encode(steps, waterDepth, pass.group, pass.last)
    },
    /** The vectors of the texels the hair strands cover (`hair`: the strands' samples), rewritten as the camera's alone at the depth
     *  of their nearest sample, the mean of them or the largest (`type`), flagged as a pixel that moves by itself, and as one resolved
     *  at once where a sample moves faster than `threshold` (`HairVelocityInputs`). None before the stage ran this image. */
    encodeHair(steps: ComputeRun, hair: HairVelocityInputs) {
      if (pass.group && pass.last) pass.hairs.encode(steps, hair, pass.group, pass.last)
    },
    /** The grass's blades drew their own vectors into `vectors` this image (`grassVelocity`): the
     *  measure that follows writes them over its own, in its pass. `undefined`, at each image's
     *  entry (`followVelocity`), forgets an image's that no measure followed. */
    drawGrass(vectors: GPUTextureView | undefined) {
      pass.grass = vectors
    },
    /** The group names the target no more. */
    forget() {
      pass.group = undefined
      pass.last = undefined
      pass.waters.forget()
      pass.hairs.forget()
      pass.grasses.forget()
      pass.identity.clear()
    },
    /** The strands' rule given back, with the stage. */
    destroy: pass.hairs.destroy,
  }
}

/** What the stage's pass keeps (`velocityPass`): what it is made of, its group and the grid of the
 *  image it measured (`last`), the pipeline it drew with last (`drew`), the vectors the grass's
 *  blades drew this image (`grass`, patched by its next measure alone), and its patches. */
type PassState = {
  readonly device: GPUDevice
  readonly target: ReturnType<typeof vectorTarget>
  readonly uniform: GPUBuffer
  readonly programs: ReturnType<typeof velocityProgram>
  readonly identity: ReturnType<typeof createWebgpuBindIdentity>
  group: GPUBindGroup | undefined
  last: readonly number[] | undefined
  drew: GPUComputePipeline | undefined
  grass: GPUTextureView | undefined
  readonly waters: ReturnType<typeof waterPatch>
  readonly hairs: ReturnType<typeof hairPatch>
  readonly grasses: ReturnType<typeof grassPatch>
}

/** The stage's measure of `inputs` over the `render` grid by `pass` (`velocityPass`), by the
 *  program of an image that draws displaced surfaces where `tessellated`: whether it was encoded. */
function encodeVelocityPass(
  pass: PassState,
  encoder: GPUCommandEncoder,
  inputs: VelocityInputs,
  render: readonly number[],
  tessellated: boolean,
) {
  const { identity, programs, target } = pass
  const drawn = pass.grass
  pass.grass = undefined
  const { next } = identity
  nameVelocityInputs(next, inputs, target.view)
  if (identity.moved() || !pass.group)
    pass.group = velocityGroup(pass.device, programs.layout, inputs, pass.uniform, target)
  const pipeline = tessellated
    ? landedStage(programs.displaced)
    : (landedStage(programs.flat) ?? pass.drew)
  pass.last = pipeline ? render : undefined
  if (!pipeline) return false
  pass.drew = pipeline
  // The surfaces' own vectors over the `render` texels: a pass of their own.
  const compute = encoder.beginComputePass(PASS)
  dispatchTiled(compute, pipeline, pass.group, render[0], render[1], TEXEL_TILE)
  // The grass's own vectors over the stage's, where its blades drew them this image.
  if (drawn) pass.grasses.encode(compute, drawn, pass.group, render)
  compute.end()
  return true
}

/** What the stage keeps of an image: whether a pass reads its vectors (`active`, `followVelocity`)
 *  and the stage wrote them (`measured`); its decisions, read by the temporal pass that follows: the
 *  scene compared with the last (`scan`), a placement moved (`moved`), something in the image moves by
 *  itself — a placement, a deformation, an offset that reads a clock (`movers`, `imageMovers`): where
 *  nothing does, every point moves by the camera alone —, a see-through surface does (`layerMovers`:
 *  where none does, the transparents' front surface moves by the camera alone, whatever else moves),
 *  and nothing moved since the last image (`still`, `imageStill`): its vectors are zero, a pass that
 *  blurs by them has nothing to do. */
const imageDecisions = () => ({
  active: false,
  measured: false,
  scan: false,
  moved: false,
  movers: false,
  layerMovers: false,
  still: true,
})

/**
 * THE VELOCITY STAGE OF A VIEW: the target every pass that reads the motion of the image's texels
 * reads — the motion of each render texel's own surface, as a reprojection vector
 * (`VECTOR_FORMAT`, `encodeOwnVector`), dilated by none —, written
 * once an image before the lighting (`encodeVelocity`, `velocityFrame.ts`), and what it is
 * measured with: the view's last image (`frame`, the one the temporal pass keeps its history by) and
 * the uniform it reads (`TAA_VIEW`); the placements' poses are the cut's, now and as the last drawn
 * frame drew them (`../../geometry/dag/previousPoses.ts`). The target is made at the size the render
 * targets are made at (`ensure`), when a pass reads it, and given back (`release`) once none does;
 * the program and the view's last image stay.
 */
export function createVelocity(device: GPUDevice, wpo: WpoSet = NO_WPO) {
  const frame = createTaaFrameState()
  const uniform = viewUniform(device)
  const target = vectorTarget(device)
  const pass = velocityPass(device, target, uniform, wpo)
  const size = [0, 0]
  const release = () => {
    target.release()
    pass.forget()
    size[0] = size[1] = 0
  }
  return joined({
    /** The view's last image: what the stage and the temporal pass keep from image to image. */
    frame,
    /** The uniform the stage reads (`TAA_VIEW`). */
    uniform,
    /** The offsets the surfaces' vertices are placed by, which the stage and the passes that read the
     *  frame's surfaces were made with. */
    wpo,
    ...imageDecisions(),
    /** The size the vectors are made at, 0 × 0 before `ensure`. */
    size: size as readonly number[],
    get bytes() {
      return target.bytes
    },
    /** Each render texel's own reprojection vector (`encodeOwnVector`) of the last image measured. */
    get vectors() {
      if (!target.view) throw new Error('VELOCITY_TARGET_MISSING')
      return target.view
    },
    /** The target at `w × h`, the largest grid an image is drawn at; made again where it moved. */
    ensure(w: number, h: number) {
      target.fit(w, h)
      size[0] = w
      size[1] = h
    },
    /** Encodes the measure of the frame's inputs over the `render` grid, which the uniform was
     *  written for, by the program of an image that draws displaced surfaces where `tessellated`
     *  (`TaaFrameState.tessellated`), or the one drawn with last while the flat one compiles
     *  (`velocityPass`), then the grass's own vectors over it where its blades drew some this image
     *  (`drawGrass`); whether it was encoded: not where no program landed yet. */
    encode: pass.encode,
    /** The grass's blades drew their own vectors this image (`velocityPass`). */
    drawGrass: pass.drawGrass,
    /** Rewrites the vectors of the texels the thin water covers (`velocityPass`). */
    encodeWater: pass.encodeWater,
    /** Rewrites the vectors of the texels the hair strands cover (`velocityPass`). */
    encodeHair: pass.encodeHair,
    /** Gives the target back, which no pass reads. */
    release,
    dispose() {
      release()
      uniform.destroy()
      pass.destroy()
    },
  })
}

/** A view's velocity stage (`createVelocity`). */
export type Velocity = ReturnType<typeof createVelocity>
