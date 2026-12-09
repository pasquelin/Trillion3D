import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { oncePerSharedDevice } from '../../gpu/core/deviceTenure.ts'
import { standInBuffer } from '../../gpu/core/standIns.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import type { WgslDecl } from '../../../../math/src/wgsl/decl.ts'
import { preparedPipeline, UNCULLED_TRIANGLES } from '../../lighting/deferred/fullscreen.ts'
import type { ContractKey } from '../../lighting/deferred/contractCuts.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'
import type { HairNodes } from './compactionPass.ts'
import { hairLightPassWgsl, hairSkyPassWgsl, HAIR_LIGHT_GROUP } from './hairLightWgsl.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** The grid the light is drawn into, cleared or added to, and the light's pass: written in place by each draw. */
const lightTarget = {
  clearValue: { r: 0, g: 0, b: 0, a: 0 },
  loadOp: 'clear',
  storeOp: 'store',
} as GPURenderPassColorAttachment
const LIGHT_PASS: GPURenderPassDescriptor = frameRecord({
  label: `${HAIR_STRANDS_PASS_PREFIX}light`,
  colorAttachments: [lightTarget],
})

/** The format of the strands' light: the rgb of each sample, multiplied by its coverage, and the coverage. */
export const HAIR_LIGHT_FORMAT: GPUTextureFormat = 'rgba16float'

/** The group 1 layout of the pass: the samples, the masks, the light slots, the parameters and the table. */
export const hairLightLayout = oncePerDevice((device) => {
  const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const storage = (binding: number, visibility: number): GPUBindGroupLayoutEntry => ({
    binding,
    visibility,
    buffer: { type: 'read-only-storage' },
  })
  const G = HAIR_LIGHT_GROUP
  return device.createBindGroupLayout({
    label: `${HAIR_STRANDS_PASS_PREFIX}light`,
    entries: [
      storage(G.nodeCoord, GPUShaderStage.FRAGMENT),
      storage(G.nodeData, GPUShaderStage.FRAGMENT),
      storage(G.nodeCounter, both),
      storage(G.transmittance, GPUShaderStage.FRAGMENT),
      storage(G.slots, GPUShaderStage.FRAGMENT),
      { binding: G.params, visibility: both, buffer: { type: 'uniform' } },
      {
        binding: G.lut,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'float', viewDimension: '3d' },
      },
      {
        binding: G.lutSampler,
        visibility: GPUShaderStage.FRAGMENT,
        sampler: { type: 'filtering' },
      },
      {
        binding: G.scene,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'unfilterable-float' },
      },
      {
        binding: G.env,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'unfilterable-float' },
      },
      // The draws of the sampled lighting (`modules/sampledLights/hairWgsl.ts`): read by the sampled form of the pass alone.
      storage(G.draws, GPUShaderStage.FRAGMENT),
    ],
  })
})

/** The sampler of the table of the fibre's scattering: bilinear, clamped to the edge. */
export const hairTableSampler = oncePerDevice((device) =>
  device.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    addressModeU: 'clamp-to-edge',
    addressModeV: 'clamp-to-edge',
    addressModeW: 'clamp-to-edge',
  }),
)

/**
 * The pipeline that lights the strands' samples, for the lights `key` describes: group 0 is `localLayout`, the
 * lit program's local lights' group layout (the resources the lights are lit through, bound by the program with
 * the masks of the strands in place of the surfaces'), group 1 the hair's (`hairLightLayout`). Made once for a
 * layout (the program's own): the pair of pipelines, the first batch's that writes the light and the next batches' that
 * add theirs to it; each `get()` gives its pipeline, none while it compiles.
 */
export function hairLightPipeline(
  device: GPUDevice,
  localLayout: GPUBindGroupLayout,
  key: ContractKey,
  label: string,
  sampled = false,
) {
  const pipelines = sampled ? sampledLightPipelines : lightPipelines
  let made = pipelines.get(localLayout)
  if (!made)
    pipelines.set(localLayout, (made = makeLightPipeline(device, localLayout, key, label, sampled)))
  return made
}

const lightPipelines = new WeakMap<GPUBindGroupLayout, ReturnType<typeof makeLightPipeline>>()
/** The pipelines of the form that lights the local lights from the draws of the sampled lighting. */
const sampledLightPipelines = new WeakMap<
  GPUBindGroupLayout,
  ReturnType<typeof makeLightPipeline>
>()

function makeLightPipeline(
  device: GPUDevice,
  localLayout: GPUBindGroupLayout,
  key: ContractKey,
  label: string,
  sampled: boolean,
) {
  const name = `${HAIR_STRANDS_PASS_PREFIX}light ${label}${sampled ? ' sampled' : ''}`
  const { module, layout } = lightProgram(
    device,
    name,
    hairLightPassWgsl(key, sampled),
    localLayout,
  )
  return {
    first: lightPipeline(device, name, layout, module, 'hairLightMain'),
    next: lightPipeline(device, name, layout, module, 'hairLightMain', ADD_BLEND),
  }
}

/** The module of a lighting program and its layout: `group0`, then the hair's group 1. */
function lightProgram(
  device: GPUDevice,
  name: string,
  program: WgslDecl,
  group0: GPUBindGroupLayout,
) {
  return {
    module: device.createShaderModule({ label: name, code: wgslModule(program) }),
    layout: device.createPipelineLayout({ bindGroupLayouts: [group0, hairLightLayout(device)] }),
  }
}

/** A pipeline that lights the strands' samples into the light target (`HAIR_LIGHT_FORMAT`) over
 *  `layout`: `module`'s `entryPoint` after its `hairLightVs`, `blend` blending. */
const lightPipeline = (
  device: GPUDevice,
  label: string,
  layout: GPUPipelineLayout,
  module: GPUShaderModule,
  entryPoint: string,
  blend?: GPUBlendState,
) =>
  preparedPipeline(device, {
    label,
    layout,
    vertex: { module, entryPoint: 'hairLightVs' },
    fragment: { module, entryPoint, targets: [{ format: HAIR_LIGHT_FORMAT, blend }] },
    primitive: UNCULLED_TRIANGLES,
  })

/** The light of a pass added to the light already in the target. */
const ADD_BLEND: GPUBlendState = {
  color: { operation: 'add', srcFactor: 'one', dstFactor: 'one' },
  alpha: { operation: 'max', srcFactor: 'one', dstFactor: 'one' },
}

/**
 * The pipeline that adds the sky light to the strands' samples (the default integration, `hairSkyPassWgsl`): group 0 is
 * `indirectLayout`, the lit program's indirect group layout, group 1 the hair's. None while it compiles.
 */
export function hairSkyPipeline(
  device: GPUDevice,
  indirectLayout: GPUBindGroupLayout,
  cubed: boolean,
  label: string,
) {
  let made = skyPipelines.get(indirectLayout)
  if (!made)
    skyPipelines.set(indirectLayout, (made = makeSkyPipeline(device, indirectLayout, cubed, label)))
  return made
}

const skyPipelines = new WeakMap<GPUBindGroupLayout, ReturnType<typeof makeSkyPipeline>>()

function makeSkyPipeline(
  device: GPUDevice,
  indirectLayout: GPUBindGroupLayout,
  cubed: boolean,
  label: string,
) {
  const name = `${HAIR_STRANDS_PASS_PREFIX}sky ${label}`
  const { module, layout } = lightProgram(device, name, hairSkyPassWgsl(cubed), indirectLayout)
  return lightPipeline(device, name, layout, module, 'hairSkyMain', ADD_BLEND)
}

/** What the pass reads in its group 1. */
interface HairLightResources {
  readonly nodes: HairNodes
  /** The transmittance masks, a block of one word a sample for each lit light (`transmittance[slot * samples + sample]`). */
  readonly masks: GPUBuffer
  /** The slot of each light's block in `masks` by the light's rank, `HAIR_LIGHT_NO_SLOT` for none. */
  readonly slots: GPUBuffer
  /** `HairLightParams`: the samples' count, the components, the side of the target. */
  readonly params: GPUBuffer
  readonly lut: GPUTextureView
  /** The lit image the samples that scatter its light read. */
  readonly scene: GPUTextureView
  /** The strands' light from the probe cache (`HAIR_ENV_KERNEL`), read where the sky pass is told to. */
  readonly env: GPUTextureView
  /** The draws of the sampled lighting, none: a stand-in the plain form never reads. */
  readonly draws?: GPUBuffer
}

/** The buffer the draws' binding holds where the pass is not the sampled form. */
const noDraws = oncePerSharedDevice((device) =>
  standInBuffer(device, `${HAIR_STRANDS_PASS_PREFIX}no sampled draws`, 16, GPUBufferUsage.STORAGE),
)

/** The group 1 of a frame's pass. */
export function hairLightGroup(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  r: HairLightResources,
) {
  return device.createBindGroup({
    layout,
    entries: sequentialEntries([
      { buffer: r.nodes.nodeCoord },
      { buffer: r.nodes.nodeData },
      { buffer: r.nodes.nodeCounter },
      { buffer: r.masks },
      { buffer: r.slots },
      { buffer: r.params },
      r.lut,
      hairTableSampler(device),
      r.scene,
      r.env,
      { buffer: r.draws ?? noDraws(device) },
    ]),
  })
}

/** The side of the square the samples are laid on, for room for `capacity` of them. */
export const hairLightSide = (capacity: number) => Math.max(1, Math.ceil(Math.sqrt(capacity)))

/**
 * Draws a pass over the strands' samples into `target` (a `HAIR_LIGHT_FORMAT` texture of `hairLightSide(capacity)`
 * squared): the light's, cleared to nothing, or the sky's, added to the light (`add`). One triangle over the grid the
 * samples fill, the fragments past their count dropped. `group0` is the lit program's local group, made with the
 * strands' masks, or its indirect group.
 */
export function encodeHairLight(
  encoder: GPUCommandEncoder,
  pipeline: GPURenderPipeline,
  group0: GPUBindGroup,
  group1: GPUBindGroup,
  target: GPUTextureView,
  add = false,
) {
  lightTarget.view = target
  lightTarget.loadOp = add ? 'load' : 'clear'
  const pass = encoder.beginRenderPass(LIGHT_PASS)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group0)
  pass.setBindGroup(1, group1)
  pass.draw(3)
  pass.end()
}
