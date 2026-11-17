import { noiseViewOn } from '../../gpu/noise/blueNoiseTextures.ts'
import { askedKey, ensureSet, heldFor, keyCopy, type HeldSet } from '../../gpu/core/heldTextures.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { startedComputeStages } from '../../gpu/core/computeStages.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { wordViews } from '../../gpu/core/wordViews.ts'
import { writeChanged } from '../../gpu/core/writeChanged.ts'
import { computeBufferEntry, sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { boundGroups } from '../../gpu/bind/boundGroups.ts'
import type { HairNodes } from './compactionPass.ts'
import type { ResourceAllocator } from '../../gpu/core/resourceAllocator.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { litProbes } from '../../frame/prepare/lit.ts'
import { skyLightReadOf } from '../../frame/render/skyLightState.ts'
import type { ViewProbeStage } from '../bounce/engine.ts'
import { reflectionGroup } from '../../lighting/rays/view/group.ts'
import { reflectionLayout } from '../../lighting/rays/view/layouts.ts'
import { REFLECTION_GROUP } from '../../lighting/rays/view/viewLayout.ts'
import { bakedLightVolumeOf } from '../../modules/bakedLight/engine.ts'
import { bakedLightVolumeLayoutEntries } from '../../lighting/bakedLightVolume/textures.ts'
import { lightingPhase } from '../../lighting/surfaceAtlas/lighting/phase.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'
import {
  HAIR_ENV_ENTRY,
  HAIR_ENV_GROUP,
  HAIR_ENV_PARAM_WORDS,
  hairEnvKernel,
  hairEnvSkyProgram,
  type HairEnvironmentMode,
} from './envWgsl.ts'
import { HAIR_LIGHT_FORMAT, hairLightSide, hairTableSampler } from './hairLightPass.ts'
import {
  HAIR_STATIC_ENTRY,
  HAIR_STATIC_GROUP,
  HAIR_STATIC_LIGHTMAP_FIRST,
  hairStaticLightWgsl,
} from './staticLightWgsl.ts'
import type { HairViewGpu } from './viewGpu.ts'
import { strandNodeEntries } from './strandBindings.ts'

/** The pixels a strand's screen ray is marched over. */
const SCREEN_TRACE_LENGTH = 256

/** The grid the environment's light is written to (a texel a sample, the grid of the strands' light) and the parameters of the kernel. */
function allocateEnvironment(allocator: ResourceAllocator, side: number) {
  return {
    grid: allocator.texture('environment light', [side, side], HAIR_LIGHT_FORMAT, {
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    }),
    params: allocator.buffer('environment parameters', HAIR_ENV_PARAM_WORDS, 'uniform'),
  }
}

/** What the environment keeps with its resources: the words of its parameters, the kernel's group 2 over the samples, the table and (for the integrations that trace the voxels) the volume it was made for,
 *  the integration of the image, whether a kernel ran in the image, and the stage of each integration the view probes' pass is given. */
interface EnvironmentExtra {
  readonly side: number
  readonly words: ReturnType<typeof wordViews>
  group?: {
    mode: HairEnvironmentMode
    nodes: object
    lut: GPUTextureView
    voxels: object | undefined
    noise: GPUTextureView | undefined
    made: GPUBindGroup
  }
  /** The integration of this image: the setting's, or the default where the volume it traces is none. */
  mode: HairEnvironmentMode
  /** Whether a kernel ran in this image: the sky pass of the strands reads the grid then, else computes the sky light's. */
  ran: boolean
  /** Whether the grid holds the static light of the baked light volume (`encodeHairStaticLight`): the sky pass adds it to the sky light's. */
  staticLit: boolean
  readonly stages: Partial<Record<HairEnvironmentMode, ViewProbeStage>>
  /** The static light's groups (`staticLightBinds`). */
  readonly staticBinds: ReturnType<typeof staticLightBinds>
}

/** The strands' environment light of a view, kept with it (`HairViewGpu.environment`). */
export type HairEnvironment = ReturnType<typeof allocateEnvironment> & EnvironmentExtra & HeldSet

const storage = (binding: number) => computeBufferEntry(binding, 'read-only-storage')

/** The layout of the kernel's own group (group 2) for the integration `mode`. */
const envLayout = (device: GPUDevice, mode: HairEnvironmentMode) => {
  const G = HAIR_ENV_GROUP
  return device.createBindGroupLayout({
    label: `${HAIR_STRANDS_PASS_PREFIX}environment ${mode}`,
    entries: [
      ...strandNodeEntries(G),
      { binding: G.params, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      {
        binding: G.out,
        visibility: GPUShaderStage.COMPUTE,
        storageTexture: { access: 'write-only', format: HAIR_LIGHT_FORMAT },
      },
      ...(mode === 'sh'
        ? []
        : [
            {
              binding: G.voxelParams,
              visibility: GPUShaderStage.COMPUTE,
              buffer: { type: 'uniform' as const },
            },
            storage(G.voxelNodes),
            storage(G.voxelPageIndex),
            storage(G.voxels),
          ]),
      ...(mode === 'uniform'
        ? [
            {
              binding: G.blueNoise,
              visibility: GPUShaderStage.COMPUTE,
              texture: { sampleType: 'unfilterable-float' as const },
            },
          ]
        : []),
    ],
  })
}

/**
 * THE STRANDS' ENVIRONMENT LIGHT, armed before the view probes are cast: while the image holds lit strands and the table of the fibre, a kernel of the integration the settings
 * name (`hairEnvironmentIntegration`) gathers the light along its directions into a grid the strands' sky pass reads (`environment.ran`). Where the world is lit by probes the kernel is a
 * stage of the view probes' pass, reading the probe cache (`WebgpuBounceState.stage`); else `encodeHairEnvironment` runs it where the sky light is the source. The `adhoc` and `uniform`
 * integrations trace the strands' voxels: without them the default (`sh`) is taken. The grid exists whenever the strands do.
 */
export function armHairEnvironment(rt: WebgpuPagesRuntime, device: GPUDevice, view: HairViewGpu) {
  const nodes = view.record?.nodes
  const { inputs } = view
  if (view.environment) view.environment.ran = view.environment.staticLit = false
  rt.bounce.stage = undefined
  if (!view.visible || !nodes) return
  const env = environmentOf(view, device, hairLightSide(nodes.capacity))
  if (!env) return
  const sky = inputs.sky
  env.mode = sky && view.voxel.encoded && inputs.voxel ? sky.integration : 'sh'
  const { u, f } = env.words
  u[0] = inputs.components ?? 0
  u[1] = sky?.sampleCount ?? 1
  u[2] = lightingPhase(rt)
  u[3] = inputs.voxel?.jitterMode ?? 0
  f[4] = sky?.distanceThreshold ?? 0
  f[5] = inputs.voxel?.densityScaleEnvironment ?? 0
  f[6] = inputs.voxel?.depthBiasScaleEnvironment ?? 0
  f[7] = inputs.voxel?.steppingScaleEnvironment ?? 1
  u[8] = sky?.screenTrace ? 1 : 0
  f[10] = SCREEN_TRACE_LENGTH
  writeChanged(device, env.params, u, 0, HAIR_ENV_PARAM_WORDS)
  // The stage runs only where the table of the fibre and the cache are there to read.
  if (view.lut && litProbes(rt)?.cache)
    rt.bounce.stage = env.stages[env.mode] ??= environmentStage(device, view, env)
}

/** @internal The view's environment grid of `side` texels: the one it holds where it is for that side — compared in place, its
 *  making not asked (`makeEnvironment`) —, else made and held by the view; none where the device has no room, the view then
 *  holding none: the grid it held was given back. */
export function environmentOf(view: HairViewGpu, device: GPUDevice, side: number) {
  const held = view.environment
  const asked = ENVIRONMENT_KEY
  asked[0] = side
  return heldFor(held, asked) ? held : makeEnvironment(view, device, side, asked)
}

/** The key the environment grid is asked for: its side. */
const ENVIRONMENT_KEY = frameRecord(askedKey(1))

/** The grid `environmentOf` makes. A function of its own: the closures that make it read the arguments, which would put them in a
 *  context every call made, the call that finds its grid held too. */
function makeEnvironment(
  view: HairViewGpu,
  device: GPUDevice,
  side: number,
  asked: readonly unknown[],
) {
  return (view.environment = ensureSet<ReturnType<typeof allocateEnvironment>, EnvironmentExtra>(
    view.environment,
    device,
    {
      key: keyCopy(asked),
      what: 'the environment light of the hair strands',
      label: `${HAIR_STRANDS_PASS_PREFIX}environment`,
    },
    (allocator) => allocateEnvironment(allocator, side),
    () => ({
      side,
      words: wordViews(new ArrayBuffer(HAIR_ENV_PARAM_WORDS * 4)),
      mode: 'sh',
      ran: false,
      staticLit: false,
      stages: {},
      staticBinds: staticLightBinds(),
    }),
  ).resources)
}

/** The view probes' stage of the integration `env.mode`, made once an integration (`EnvironmentExtra.stages`). A function of
 *  its own: its closures read the arguments, which would put them — the device and the view — in a context every image made. */
function environmentStage(
  device: GPUDevice,
  view: HairViewGpu,
  env: HairEnvironment,
): ViewProbeStage {
  return {
    key: `hair-environment-${env.mode}`,
    entry: HAIR_ENV_ENTRY,
    block: hairEnvKernel(env.mode, 'cache'),
    layout: (gpu) => envLayout(gpu, env.mode),
    encode: (pass) => dispatchEnvironment(device, pass, view),
  }
}

/** The kernel's group 2 over the samples and the table, and the volume the integration traces (made again when one moved). */
function groupOf(device: GPUDevice, view: HairViewGpu, env: HairEnvironment) {
  const nodes = view.record!.nodes
  const lut = view.lut!.view
  const volume = env.mode === 'sh' ? undefined : view.voxel.encoded
  const noise = env.mode === 'uniform' ? noiseViewOn(device) : undefined
  const held = env.group
  if (
    held &&
    held.mode === env.mode &&
    held.nodes === nodes &&
    held.lut === lut &&
    held.voxels === volume &&
    held.noise === noise
  )
    return held.made
  const G = HAIR_ENV_GROUP
  const made = device.createBindGroup({
    layout: envLayout(device, env.mode),
    entries: [
      ...sequentialEntries([
        { buffer: nodes.nodeCoord },
        { buffer: nodes.nodeData },
        { buffer: nodes.nodeCounter },
        lut,
        hairTableSampler(device),
        { buffer: env.params },
        env.grid,
      ]),
      ...(volume
        ? [
            { binding: G.voxelParams, resource: { buffer: volume.paramsBuffer } },
            { binding: G.voxelNodes, resource: { buffer: volume.nodes } },
            { binding: G.voxelPageIndex, resource: { buffer: volume.pageIndex } },
            { binding: G.voxels, resource: { buffer: volume.voxels } },
          ]
        : []),
      ...(env.mode === 'uniform' ? [{ binding: G.blueNoise, resource: noiseViewOn(device) }] : []),
    ],
  })
  env.group = { mode: env.mode, nodes, lut, voxels: volume, noise, made }
  return made
}

/** Dispatches the kernel over the stored samples in `pass`, its pipeline set (group 2 only). */
function dispatchEnvironment(device: GPUDevice, pass: GPUComputePassEncoder, view: HairViewGpu) {
  const env = view.environment
  if (!env || !view.record || !view.lut) return
  pass.setBindGroup(2, groupOf(device, view, env))
  pass.dispatchWorkgroupsIndirect(view.record.nodes.nodeArgs, 0)
  env.ran = true
}

/** The sky gather's kernels of a device, compiled off the frame, by integration. */
const skyKernels = new WeakMap<
  GPUDevice,
  Map<HairEnvironmentMode, ReturnType<typeof startedSkyKernel>>
>()

function startedSkyKernel(device: GPUDevice, mode: HairEnvironmentMode) {
  const label = `${HAIR_STRANDS_PASS_PREFIX}environment ${mode} sky`
  const empty = device.createBindGroupLayout({ entries: [] })
  const stages = startedComputeStages(
    device,
    label,
    device.createPipelineLayout({
      bindGroupLayouts: [empty, reflectionLayout(device), envLayout(device, mode)],
    }),
    device.createShaderModule({ label, code: hairEnvSkyProgram(mode) }),
    [HAIR_ENV_ENTRY],
  )
  return {
    empty: device.createBindGroup({ layout: empty, entries: [] }),
    /** The kernel's own pass. */
    pass: { label } as GPUComputePassDescriptor,
    get ready() {
      return stages.ready
    },
    /** Whether the kernel is compiled, swapped in while it is not (`ComputeStages.swapped`): its landing tells `gate`. */
    swapped: (gate: LandingGate) => stages.swapped(gate),
    pipeline: () => stages.pipelineOf(HAIR_ENV_ENTRY),
  }
}

/**
 * The environment light of the strands where no probe cast it in this image (`environment.ran` false) and the integration is not the default: the kernel of the `mode` runs as a pass of its own, gathering
 * the sky light along its directions. The reflection group is the frame's (the depth pyramid its screen ray marches, the lighting's view, the sky light). Nothing while the kernel compiles or the frame
 * lacks the reflection (the sky pass then takes the sky light as the default does).
 */
export function encodeHairEnvironment(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  view: HairViewGpu,
) {
  const env = view.environment
  const { reflection } = rt.gpu
  const depth = rt.vis.gpuHiz?.depth()
  const lightView = rt.gpu.deferred?.uniform
  if (
    !env ||
    env.ran ||
    env.mode === 'sh' ||
    !view.record ||
    !view.lut ||
    !reflection ||
    !depth ||
    !lightView
  )
    return
  let byMode = skyKernels.get(device)
  if (!byMode) skyKernels.set(device, (byMode = new Map()))
  let kernel = byMode.get(env.mode)
  if (!kernel) byMode.set(env.mode, (kernel = startedSkyKernel(device, env.mode)))
  if (!kernel.swapped(rt.run.gate)) return
  const pass = encoder.beginComputePass(kernel.pass)
  pass.setPipeline(kernel.pipeline())
  pass.setBindGroup(0, kernel.empty)
  pass.setBindGroup(
    REFLECTION_GROUP,
    reflectionGroup(reflection, depth, lightView, skyLightReadOf(rt)),
  )
  dispatchEnvironment(device, pass, view)
  pass.end()
}

/** The kernel of the static light of a device, compiled off the frame: its layouts, its pipeline and the group of its parameters. */
const staticKernels = new WeakMap<GPUDevice, ReturnType<typeof startedStaticKernel>>()

/** The layout of the static kernel's own group (group 1). */
const staticLayout = (device: GPUDevice) => {
  const G = HAIR_STATIC_GROUP
  return device.createBindGroupLayout({
    label: `${HAIR_STRANDS_PASS_PREFIX}static light`,
    entries: [
      ...strandNodeEntries(G),
      { binding: G.params, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: G.view, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      {
        binding: G.out,
        visibility: GPUShaderStage.COMPUTE,
        storageTexture: { access: 'write-only', format: HAIR_LIGHT_FORMAT },
      },
    ],
  })
}

function startedStaticKernel(device: GPUDevice) {
  const label = `${HAIR_STRANDS_PASS_PREFIX}static light`
  const lightmap = device.createBindGroupLayout({
    entries: bakedLightVolumeLayoutEntries(HAIR_STATIC_LIGHTMAP_FIRST, GPUShaderStage.COMPUTE),
  })
  const own = staticLayout(device)
  const stages = startedComputeStages(
    device,
    label,
    device.createPipelineLayout({ bindGroupLayouts: [lightmap, own] }),
    device.createShaderModule({ label, code: hairStaticLightWgsl }),
    [HAIR_STATIC_ENTRY],
  )
  return {
    own,
    /** The kernel's own pass. */
    pass: { label } as GPUComputePassDescriptor,
    get ready() {
      return stages.ready
    },
    /** Whether the kernel is compiled, swapped in while it is not (`ComputeStages.swapped`): its landing tells `gate`. */
    swapped: (gate: LandingGate) => stages.swapped(gate),
    pipeline: () => stages.pipelineOf(HAIR_STATIC_ENTRY),
  }
}

/**
 * The static light of the strands where the world is lit by no probe and the integration is the default: the baked light volume's light along the direction each sample is lit from, written to the
 * grid the sky pass adds to the sky light (`environment.staticLit`). Nothing where the scene has no lightmap, a probe cast the light (`environment.ran`) or the kernel compiles.
 */
export function encodeHairStaticLight(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  view: HairViewGpu,
) {
  const env = view.environment
  const lightmap = bakedLightVolumeOf(rt, device)
  const uniform = rt.gpu.deferred?.uniform
  if (!env) return
  if (env.ran || env.mode !== 'sh' || !lightmap || !uniform || !view.record || !view.lut) {
    // No group of the image: what the last one named — a lightmap its module let go, a record
    // replaced — is let go with it, not held while the environment lives.
    env.staticBinds.lightmap.clear()
    env.staticBinds.own.clear()
    return
  }
  let kernel = staticKernels.get(device)
  if (!kernel) staticKernels.set(device, (kernel = startedStaticKernel(device)))
  if (!kernel.swapped(rt.run.gate)) return
  const nodes = view.record.nodes
  const pipeline = kernel.pipeline()
  const binds = env.staticBinds
  const pass = encoder.beginComputePass(kernel.pass)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, binds.lightmap(device, pipeline, lightmap, undefined, undefined))
  pass.setBindGroup(1, binds.own(device, pipeline, env, nodes, view.lut.view, uniform))
  pass.dispatchWorkgroupsIndirect(nodes.nodeArgs, 0)
  pass.end()
  env.staticLit = true
}

/** The groups of the static light's kernel (`encodeHairStaticLight`), kept by the environment while what they name stays
 *  (`boundGroups`): the lightmap's, and its own over the samples, the table, the parameters, the view block and the grid. */
export const staticLightBinds = () => ({
  lightmap: boundGroups<{ entries(first: number): GPUBindGroupEntry[] }, undefined, undefined>(
    1,
    (device, pipeline, lightmap) =>
      device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: lightmap.entries(HAIR_STATIC_LIGHTMAP_FIRST),
      }),
  ),
  own: boundGroups<ReturnType<typeof allocateEnvironment>, HairNodes, GPUTextureView, GPUBuffer>(
    1,
    (device, _pipeline, env, nodes, lut, uniform) =>
      device.createBindGroup({
        layout: staticKernels.get(device)!.own,
        entries: [
          ...sequentialEntries([
            { buffer: nodes.nodeCoord },
            { buffer: nodes.nodeData },
            { buffer: nodes.nodeCounter },
            lut,
            hairTableSampler(device),
            { buffer: env.params },
          ]),
          { binding: HAIR_STATIC_GROUP.view, resource: { buffer: uniform } },
          { binding: HAIR_STATIC_GROUP.out, resource: env.grid },
        ],
      }),
  ),
})
