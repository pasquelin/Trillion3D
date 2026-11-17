/**
 * THE SHADOW CASTER VIEWS' RAYS OF A RUNTIME (`castersWgsl.ts`): the pass that casts them where the image does (`castersGate.ts`, read while this code may be absent), over the scene trace the lighting made for the image (`SceneRays`).
 * The hits stay in a texture the size of the draw until the next image; the views paint them (`../visualizeWgsl.ts`). Nothing and no texture while the views are not asked or the scene cannot be traced.
 */
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { dagReadGroupEntries } from '../../../../geometry/dag/shader/bindings.ts'
import { createWebgpuBindIdentity } from '../../../../gpu/bind/bindIdentity.ts'
import { startedComputeStage } from '../../../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { releaseSized, sizedTexture, type SizedTexture } from '../../../../gpu/core/sizedTexture.ts'
import { retireOrDestroy } from '../../../../gpu/core/frameRetire.ts'
import { isPending, isSwapped } from '../../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import { sceneMaskStageOf } from '../../../../lighting/rays/sceneTrace/sceneMaskStage.ts'
import { programSwapped, type LandingGate } from '../../../../lighting/deferred/compileLedger.ts'
import { sceneTraceGroupBinder } from '../../../../lighting/rays/sceneTrace/sceneTraceGroup.ts'
import { sceneRaysOf } from '../../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { hairVoxelsOf } from '../../frame.ts'
import { followSampledLights } from '../../sampledRead.ts'
import { HAIR_SURFACE_OCCLUSION } from '../../hairSurfaceTraceWgsl.ts'
import { noiseFrame } from '../../../../frame/render/noiseFrame.ts'
import { HAIR_TRAVERSAL_MAX_DISTANCE } from '../../../hair/view/engine.ts'
import { skyLightReadOf } from '../../../../frame/render/skyLightState.ts'
import { skyLightReadBindEntries } from '../../../sky/read/engine.ts'
import { visualizeTonemapBindings } from '../../../../lighting/surfaceAtlas/sceneDebug/visualizeTonemap.ts'
import {
  CASTER_HITS_FORMAT,
  CASTER_RAY,
  CASTERS_BINDINGS as B,
  CASTERS_ENTRY,
  CASTERS_GROUP,
  CASTERS_PARAMS,
  CASTERS_SCENE,
  CASTERS_SKY,
  castersEntries,
  castersSceneEntries,
  castersSkyEntries,
  castersWgsl,
} from './castersWgsl.ts'
import {
  CASTERS_HAIR_BINDINGS as H,
  CASTERS_HAIR_ENTRY,
  CASTERS_HAIR_PARAMS,
  castersHairEntries,
  castersHairWgsl,
} from './castersHairWgsl.ts'

/** The longest a ray goes, in metres. */
const REACH = 10485.76

/** What the rays are made of on a device: the layouts, the stage of each set of graph masks (started once, off the frame) and the scene trace's binder. */
const kitOf = oncePerDevice((device: GPUDevice) => {
  const layout = device.createBindGroupLayout({
    label: 'Trillion3D sampled casters',
    entries: castersEntries(),
  })
  const scene = device.createBindGroupLayout({
    label: 'Trillion3D sampled casters scene trace',
    entries: castersSceneEntries(),
  })
  const sky = device.createBindGroupLayout({
    label: 'Trillion3D sampled casters sky light',
    entries: castersSkyEntries(),
  })
  const hairLayout = device.createBindGroupLayout({
    label: 'Trillion3D sampled casters hair',
    entries: castersHairEntries(),
  })
  let hairStage: ReturnType<typeof startedComputeStage> | undefined
  return {
    layout,
    scene,
    sky,
    sceneGroup: sceneTraceGroupBinder(device),
    hairLayout,
    /** The strands' march, its pipeline started at the first image that has hair to trace and swapped in (`programSwapped`): none
     *  while it compiles, no frame held, its landing told `gate`. */
    hairPipeline(gate: LandingGate) {
      hairStage ??= startedComputeStage(
        device,
        [hairLayout],
        castersHairWgsl(),
        CASTERS_HAIR_ENTRY,
        'Trillion3D sampled casters hair',
      )
      return programSwapped(device, hairStage, gate) ? hairStage.get() : undefined
    },
    /** The stage of each set of graph masks the rays cut by, swapped in as the hold asks (`isSwapped`). */
    stageOf: sceneMaskStageOf(
      device,
      () => [layout, scene, sky],
      castersWgsl,
      CASTERS_ENTRY,
      'Trillion3D sampled casters',
    ),
  }
})

interface CastersState {
  hits?: SizedTexture
  params?: GPUBuffer
  readonly words: Uint32Array<ArrayBuffer>
  /** The parameters' words as floats, written in place each image. */
  readonly floats: Float32Array<ArrayBuffer>
  readonly identity: ReturnType<typeof createWebgpuBindIdentity>
  group?: GPUBindGroup
  readonly skyIdentity: ReturnType<typeof createWebgpuBindIdentity>
  skyGroup?: GPUBindGroup
  /** The strands' hits, their parameters and bind group, while the image has hair to trace. */
  hair?: SizedTexture
  hairParams?: GPUBuffer
  readonly hairWords: Uint32Array<ArrayBuffer>
  readonly hairFloats: Float32Array<ArrayBuffer>
  readonly hairIdentity: ReturnType<typeof createWebgpuBindIdentity>
  hairGroup?: GPUBindGroup
  /** What an image's casters hand the views, written over at each image (`encodeCasters`). */
  readonly traced: { hits: GPUTextureView; hair: GPUTextureView | undefined }
}
const states = new WeakMap<WebgpuPagesRuntime, CastersState>()

/** The state `rt`'s casters keep across images, made at the first. */
function stateOf(rt: WebgpuPagesRuntime) {
  let state = states.get(rt)
  if (!state) {
    const words = new Uint32Array(CASTERS_PARAMS.words)
    const hairWords = new Uint32Array(CASTERS_HAIR_PARAMS.words)
    state = {
      hairWords,
      hairFloats: new Float32Array(hairWords.buffer),
      hairIdentity: createWebgpuBindIdentity(),
      words,
      floats: new Float32Array(words.buffer),
      identity: createWebgpuBindIdentity(),
      skyIdentity: createWebgpuBindIdentity(),
      traced: { hits: undefined as never, hair: undefined },
    }
    states.set(rt, state)
  }
  return state
}

/** The group of the sky light the rays read, made again when what it binds moved. */
function skyGroupOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  kit: ReturnType<typeof kitOf>,
  state: CastersState,
) {
  const sky = skyLightReadOf(rt)
  // Written by place, the list's length kept: nothing made an image.
  const skyNext = state.skyIdentity.next
  skyNext[0] = kit.sky
  skyNext[1] = sky.cube
  skyNext[2] = sky.sampler
  skyNext[3] = sky.harmonics
  skyNext[4] = sky.params
  skyNext.length = 5
  if (state.skyIdentity.moved())
    state.skyGroup = device.createBindGroup({
      label: 'Trillion3D sampled casters sky light',
      layout: kit.sky,
      entries: skyLightReadBindEntries(CASTERS_SKY, sky),
    })
  return state.skyGroup!
}

/** Writes the parameters of a draw of `size` pixels: its size and the display's, the reach of the
 *  rays, their flags and whether the tone is baked. */
function writeParams(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  state: CastersState,
  size: readonly [number, number],
  baked: boolean,
) {
  state.params ??= device.createBuffer({
    label: 'Trillion3D sampled casters params',
    size: CASTERS_PARAMS.words * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const values = followSampledLights(rt)
  const at = CASTERS_PARAMS.at
  const { words, floats } = state
  const [width, height] = size
  words[at.size] = width
  words[at.size + 1] = height
  words[at.size + 2] = rt.gpu.displaySize[0]
  words[at.size + 3] = rt.gpu.displaySize[1]
  floats[at.trace] = 0
  floats[at.trace + 1] = REACH
  words[at.ray] = casterRayFlags(
    values.sampledLightsEvaluateMaterialMode,
    values.sampledLightsForceTwoSided,
  )
  words[at.ray + 1] = baked ? 1 : 0
  device.queue.writeBuffer(state.params, 0, state.words)
  return state.params
}

/** @internal The ray flags the settings ask for. */
export const casterRayFlags = (materialMode: number, forceTwoSided: boolean) =>
  (materialMode === 0 ? CASTER_RAY.opaque : 0) | (forceTwoSided ? 0 : CASTER_RAY.cullBack)

/**
 * Casts the rays of a draw of `size` pixels across and down over the display, once an image: the view of the texture they write (and, where the image has hair to trace, of the strands' hits beside it), none while the image has no scene trace, the pass is
 * compiling or the draw is too large for a texture. The rays honour the cut-out masks when `sampledLightsEvaluateMaterialMode` is above 0 and meet the backs of one-sided triangles
 * when `sampledLightsForceTwoSided` is on.
 */
export function encodeCasters(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  size: readonly [number, number],
) {
  const rays = sceneRaysOf(rt.surfaceAtlas?.lighting, rt.run.frame)
  const deferred = rt.gpu.deferred
  const tone = visualizeTonemapBindings(rt)
  if (!rays || !deferred || !tone) return undefined
  const kit = kitOf(device)
  const stage = rays.sceneTrace.maskHold.use(
    'sampled casters',
    '',
    kit.stageOf,
    isSwapped,
    isPending,
  )?.kernel
  if (!stage?.ready) return undefined
  const pipeline = stage.pipelineOf(CASTERS_ENTRY)
  const state = stateOf(rt)
  state.hits = sizedTexture(device, state.hits, size, {
    label: 'Trillion3D sampled casters hits',
    format: CASTER_HITS_FORMAT,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })
  if (!state.hits) return undefined
  const params = writeParams(rt, device, state, size, tone.baked)
  // Written by place, the tone's resources past its first read in place: nothing made an image.
  const { next } = state.identity
  const { nodes, frames, worlds, tree } = rays.views
  let at = 0
  next[at++] = kit.layout
  next[at++] = params
  next[at++] = state.hits.view
  next[at++] = deferred.uniform
  for (let k = 1; k < tone.resources.length; k++) next[at++] = tone.resources[k]
  next[at++] = nodes
  next[at++] = frames
  next[at++] = worlds
  next[at++] = tree
  next.length = at
  if (state.identity.moved())
    state.group = device.createBindGroup({
      label: 'Trillion3D sampled casters',
      layout: kit.layout,
      entries: [
        { binding: B.params, resource: { buffer: params } },
        { binding: B.hits, resource: state.hits.view },
        { binding: B.view, resource: { buffer: deferred.uniform } },
        ...tone.resources.slice(1).map((resource, k) => ({ binding: B.tone + 1 + k, resource })),
        ...dagReadGroupEntries(rays.views),
      ],
    })
  const skyGroup = skyGroupOf(rt, device, kit, state)
  const pass = encoder.beginComputePass({ label: 'Trillion3D sampled casters' })
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, state.group!)
  pass.setBindGroup(
    CASTERS_SCENE.group,
    kit.sceneGroup(kit.scene, rays.sceneTrace, CASTERS_SCENE.first),
  )
  pass.setBindGroup(CASTERS_SKY.group, skyGroup)
  pass.dispatchWorkgroups(ceilDiv(size[0], CASTERS_GROUP), ceilDiv(size[1], CASTERS_GROUP))
  pass.end()
  const { traced } = state
  traced.hits = state.hits.view
  traced.hair = encodeCastersHair(rt, device, encoder, kit, state, deferred.uniform, size)
  return traced
}

/**
 * Marches the same rays through the strands' voxels, once an image, when the image holds hair and `sampledLightsHairVoxelTraces` holds: the view of the texture of the strands' hits, none otherwise
 * (and none while the pass compiles).
 */
function encodeCastersHair(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  kit: ReturnType<typeof kitOf>,
  state: CastersState,
  view: GPUBuffer,
  size: readonly [number, number],
) {
  const values = followSampledLights(rt)
  const voxels = hairVoxelsOf(rt, values)
  if (!voxels) {
    state.hair = releaseSized(device, state.hair)
    return undefined
  }
  const pipeline = kit.hairPipeline(rt.run.gate)
  state.hair = sizedTexture(device, state.hair, size, {
    label: 'Trillion3D sampled casters hair hits',
    format: CASTER_HITS_FORMAT,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })
  if (!pipeline || !state.hair) return undefined
  state.hairParams ??= device.createBuffer({
    label: 'Trillion3D sampled casters hair params',
    size: CASTERS_HAIR_PARAMS.words * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const { hairWords: words, hairFloats: floats } = state
  const at = CASTERS_HAIR_PARAMS.at
  words[at.size] = size[0]
  words[at.size + 1] = size[1]
  words[at.size + 2] = rt.gpu.displaySize[0]
  words[at.size + 3] = rt.gpu.displaySize[1]
  floats[at.voxel] = voxels.settings.densityScaleShadow
  floats[at.voxel + 1] = voxels.settings.steppingScaleShadow
  floats[at.voxel + 2] = HAIR_SURFACE_OCCLUSION
  floats[at.voxel + 3] = Math.min(REACH, HAIR_TRAVERSAL_MAX_DISTANCE)
  words[at.random] = voxels.settings.jitterMode
  words[at.random + 1] = noiseFrame(rt)
  device.queue.writeBuffer(state.hairParams, 0, words)
  const { set } = voxels
  const { next } = state.hairIdentity
  next[0] = kit.hairLayout
  next[1] = set.paramsBuffer
  next[2] = set.nodes
  next[3] = set.pageIndex
  next[4] = set.voxels
  next[5] = state.hairParams
  next[6] = view
  next[7] = state.hair.view
  next.length = 8
  if (state.hairIdentity.moved())
    state.hairGroup = device.createBindGroup({
      label: 'Trillion3D sampled casters hair',
      layout: kit.hairLayout,
      entries: [
        { binding: 0, resource: { buffer: set.paramsBuffer } },
        { binding: 1, resource: { buffer: set.nodes } },
        { binding: 2, resource: { buffer: set.pageIndex } },
        { binding: 3, resource: { buffer: set.voxels } },
        { binding: H.params, resource: { buffer: state.hairParams } },
        { binding: H.view, resource: { buffer: view } },
        { binding: H.hits, resource: state.hair.view },
      ],
    })
  const pass = encoder.beginComputePass({ label: 'Trillion3D sampled casters hair' })
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, state.hairGroup!)
  pass.dispatchWorkgroups(ceilDiv(size[0], CASTERS_GROUP), ceilDiv(size[1], CASTERS_GROUP))
  pass.end()
  return state.hair.view
}

/** Gives the rays' texture and parameters of `rt` back, retired with the image that may still name
 *  them. Whether it held any. */
export function releaseCasters(rt: WebgpuPagesRuntime) {
  const state = states.get(rt)
  const device = rt.gpu.device
  if (!state) return false
  if (device) {
    state.hits = releaseSized(device, state.hits)
    state.hair = releaseSized(device, state.hair)
  }
  // The image being encoded may still name them: retired, destroyed after its submit.
  for (const params of [state.params, state.hairParams]) retireOrDestroy(device, params)
  return states.delete(rt)
}
