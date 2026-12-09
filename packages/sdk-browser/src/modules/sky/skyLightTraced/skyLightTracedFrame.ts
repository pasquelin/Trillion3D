import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { RAY_TRACED_SHADOW_RULES } from '../../../../../sdk-core/src/contracts/rayTracedShadowOptions.ts'
import type { RayTracedSkyLightSettings } from '../../../../../sdk-core/src/contracts/rayTracedSkyLightOptions.ts'
import { contextReader } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import { dagReadGroupEntries } from '../../../geometry/dag/shader/bindings.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { viewKey } from '../../../frame/backend/state/viewKey.ts'
import { imagesSinceChange } from '../../../frame/render/noiseFrame.ts'
import { lightingPhase } from '../../../lighting/surfaceAtlas/lighting/phase.ts'
import { skyLightReadOf, skyLightStateOf } from '../../../frame/render/skyLightState.ts'
import { groupFor } from '../../../gpu/bind/cachedGroup.ts'
import { dispatchOn } from '../../../gpu/core/computeStages.ts'
import { preExposureOf } from '../../../post/exposure/pre.ts'
import { skyTableSize } from '../../../lighting/skyTable/skyTableWgsl.ts'
import type { ScreenReflection } from '../../../lighting/reflections/gpu.ts'
import { reflectionLightView } from '../../../lighting/rays/view/group.ts'
import type { SurfaceBuffer } from '../../../materials/surface/surfaceBuffer.ts'
import { hizLevelZeroBindEntries } from '../../../visibility/hiz/gpu/pyramidTexture.ts'
import type { HizDepth } from '../../../visibility/hiz/gpu/types.ts'
import { skyLightDiffuseBindEntries } from '../skyLight/read.ts'
import { heldDirectLightResources } from '../../../frame/prepare/contractLight.ts'
import {
  REFLECTION_DEPTH_BINDING,
  REFLECTION_LIGHT_VIEW_BINDING,
  REFLECTION_SKY_LIGHT,
  REFLECTION_VIEW_BINDING,
} from '../../../lighting/rays/view/viewLayout.ts'
import { isPending, isSwapped } from '../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import type { SkyTable } from '../../../lighting/skyTable/skyTable.ts'
import { encodeSkyTable } from '../../../lighting/skyTable/skyTableEncode.ts'
import {
  sceneRaysOf,
  type SceneRays,
} from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import {
  encodeSkyLightDenoise,
  skyLightImageWeight,
  skyLightSettlingImages,
} from './skyLightTracedDenoise.ts'
import {
  skyLightHairVoxels,
  skyLightTracedAsk,
  skyLightTracedCounts,
  skyLightTracedSettings,
  skyLightTracedWanted,
} from '../../../lighting/skyLightTraced/skyLightTracedGate.ts'
import { skyLightTracedKit } from './skyLightTracedKit.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import {
  releaseSkyLightTraced,
  skyLightRuns,
  skyLightTracedViewOf,
  skyLightViewOf,
  skyTableAt,
  type SkyLightTracedView,
} from './skyLightTracedState.ts'
import {
  SKY_COMPOSITE_BINDINGS as C,
  SKY_RAYS_BINDINGS as R,
  SKY_RAYS_GROUP,
  SKY_RAYS_SIDE,
  SKY_TRACE_BINDINGS as T,
  SKY_TRACE_GROUP,
  SKY_TRACE_ENTRY,
  SKY_TRACE_HAIR as H,
  SKY_TRACE_SCENE,
} from './skyLightTracedWgsl.ts'
import { SKY_MODEL_BINDINGS as M } from './skyLightTracedModelWgsl.ts'
import { loadedView } from '../../../lighting/deferred/fullscreen.ts'

/** Centimetres in a metre: the settings are in centimetres, the scene's lengths in metres. */
const CM = 0.01
/** The least normal bias, in centimetres, and the least offset of a ray's start off the surface, in metres (the same length). */
const LEAST_BIAS_CM = 0.01
const LEAST_START = 0.0001

const readShadow = contextReader(RAY_TRACED_SHADOW_RULES)

/** What an image lights the sky by rays with, found once the lighting made its scene trace: that trace and the compiled stage of the rays over the graph masks it holds. A view's own,
 *  written again in place at each image that plans (`skyLightTracedPlan`). */
interface SkyLightTracedPlan {
  frame: number
  rays: SceneRays
  pipeline: GPUComputePipeline
  /** The strands' voxels the pipeline marches the rays through (`skyLightHairVoxels`), none for the pipeline that does not. */
  hair: ReturnType<typeof skyLightHairVoxels>
  /** The lit image the composite adds to and the lighting's view the trace reads, held so that the encode finds both where the plan found them. */
  hdrView: GPUTextureView
  lightView: GPUBuffer
}

/** The plan of each view's image: the wanted test reads the active view, so the plan is the view's. */
const plans = new WeakMap<object, SkyLightTracedPlan>()

/**
 * The plan of this image, none while the sky is lit by the harmonics: the settings and the sky light want the rays (`skyLightTracedWanted`), the lighting made a scene trace for the image,
 * the view holds its surfaces, depth pyramid, reflection state, lit image and lighting view, and every pipeline the rays go through (the sky's table included) is compiled. It is decided once an image
 * for each view, where the scene trace is there, and everything the encode needs is decided here: the cut of the sky light's diffuse (`skyLightDiffuseTraced`) and the rays that replace it
 * are one decision, so that the encode never stops after the indirect pass cut the diffuse.
 */
function skyLightTracedPlan(rt: WebgpuPagesRuntime): SkyLightTracedPlan | undefined {
  const key = viewKey(rt.gpu)
  const held = plans.get(key)
  if (held?.frame === rt.run.frame) return held
  const { device, hdrView } = rt.gpu
  const settings = skyLightTracedSettings(rt)
  if (!device || !hdrView || !skyLightTracedWanted(rt, settings)) return undefined
  const lightView = reflectionLightView(rt)
  const rays = sceneRaysOf(rt.surfaceAtlas?.lighting, rt.run.frame)
  if (!lightView || !rays || !rt.gpu.reflection || !rt.gpu.surfaces || !rt.vis.gpuHiz?.depth())
    return undefined
  // The pixel's shading model is read from the light buffer and the toon buffer the lit passes read this image.
  const { lights, toonTables } = heldDirectLightResources()
  if (!lights || !toonTables) return undefined
  const kit = skyLightTracedKit(device)
  const hair = skyLightHairVoxels(rt, device, settings)
  // The trace's stage over the held set and the chain beside it, swapped in together whatever either answers (`isSwapped`,
  // `chainSwapped`): the session's first image waits for them; after it the sky is lit by the harmonics while one compiles, no
  // frame held, a page's read waiting for it and its landing drawing a view at rest again.
  const stage = rays.sceneTrace.maskHold.use(
    'ray traced sky light',
    hair ? 'hair voxels' : '',
    hair ? kit.hairStageOf : kit.stageOf,
    isSwapped,
    isPending,
  )?.kernel
  const chain = kit.chainSwapped(rt.run.gate)
  if (!stage?.ready || !chain) return undefined
  const plan = held ?? ({} as SkyLightTracedPlan)
  if (!held) plans.set(key, plan)
  plan.frame = rt.run.frame
  plan.rays = rays
  plan.pipeline = stage.pipelineOf(SKY_TRACE_ENTRY)
  plan.hair = hair
  plan.hdrView = hdrView
  plan.lightView = lightView
  return plan
}

/** Whether the traced light replaces the sky light's diffuse this image: the indirect pass cuts the diffuse, and the composite adds the rays' in its place. */
export const skyLightDiffuseTraced = (rt: WebgpuPagesRuntime) => !!skyLightTracedPlan(rt)

/** Whether the view's sky light still builds its temporal history: the last image denoised with accumulation, and fewer images than it takes the history to settle were drawn since the view changed. */
export function skyLightTracedSettling(rt: WebgpuPagesRuntime) {
  const view = skyLightViewOf(rt.gpu)
  return !!view?.accumulates && imagesSinceChange(rt.run) < skyLightSettlingImages(view.imageWeight)
}

/** Whether two lists of the light's words, of one length, read alike: each word equal (+0 and −0 alike) or NaN in both. */
function sameWords(held: Float32Array, now: Float32Array) {
  for (let i = 0; i < held.length; i++)
    if (held[i] !== now[i] && (held[i] === held[i] || now[i] === now[i])) return false
  return true
}

/** The sky's table of the view, made at the cube's size and built from the cube again when the light's words moved (the real-time capture's layer, the colour). False while a pipeline compiles. */
function skyTableOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  view: NonNullable<ReturnType<typeof skyLightViewOf>>,
) {
  const { uniform } = skyLightStateOf(rt)
  // The uniform's fifth word is the cube's last mip: its side is two to that power.
  const side = skyTableSize(2 ** uniform[5]!, device.limits.maxTextureDimension2D)
  const table = skyTableAt(view, side)
  if (view.tableWords && sameWords(view.tableWords, uniform)) return table
  if (
    !encodeSkyTable(device, encoder, table, skyLightReadOf(rt), true, 'Trillion3D sky light table')
  )
    return undefined
  ;(view.tableWords ??= new Float32Array(uniform.length)).set(uniform)
  return table
}

/** What the passes of one image's ray-traced sky light encode with and read, gathered once an image: the device and its encoder, the kit (layouts, stages, words), the view's pool of parameter
 *  slots and its groups, the image's plan, the view's resources and the sky's table, and the surfaces, light lists, reflection view and depth the trace and the composite read. */
interface SkyLightPasses {
  device: GPUDevice
  encoder: GPUCommandEncoder
  kit: ReturnType<typeof skyLightTracedKit>
  runs: ReturnType<typeof skyLightRuns.of>
  plan: SkyLightTracedPlan
  view: SkyLightTracedView
  table: SkyTable
  surfaces: SurfaceBuffer
  reflection: ScreenReflection
  hiz: HizDepth
  lights: GPUBuffer
  toonTables: GPUBuffer
}

/** The passes of the image being encoded, written in place by each (`encodeSkyLightTraced`) and let
 *  go once its passes are encoded (`letGoPasses`): no device, encoder nor resource of an image is
 *  named past it. */
const passes = frameRecord<SkyLightPasses>({
  device: undefined as never,
  encoder: undefined as never,
  kit: undefined as never,
  runs: undefined as never,
  plan: undefined as never,
  view: undefined as never,
  table: undefined as never,
  surfaces: undefined as never,
  reflection: undefined as never,
  hiz: undefined as never,
  lights: undefined as never,
  toonTables: undefined as never,
})

/** The passes' record let go: what an image named in it is named no more. */
function letGoPasses() {
  passes.device = passes.encoder = undefined as never
  passes.kit = passes.runs = passes.plan = passes.view = passes.table = undefined as never
  passes.surfaces = passes.reflection = passes.hiz = undefined as never
  passes.lights = passes.toonTables = undefined as never
}

/** The group of a pass that reads the parameters: a slot of the view's pool takes the kit's words, and the group is the slot's with `deps` (made by `make` where they moved). The passes that
 *  read no parameters bind none. */
function paramsGroup(
  { device, encoder, kit, runs }: SkyLightPasses,
  name: string,
  layout: GPUBindGroupLayout,
  deps: unknown[],
  make: (params: GPUBuffer) => GPUBindGroupEntry[],
) {
  const params = runs.uniforms.next(device, encoder)
  device.queue.writeBuffer(params.buffer, 0, kit.words)
  return groupFor(
    device,
    runs.groups,
    `${name}${params.index}`,
    layout,
    [params.buffer, ...deps],
    () => make(params.buffer),
  )
}

/** The directions of the decoupled generation, drawn once in their table from the sky's: `samples` a pixel of it, at the image's `frame`. */
function encodeSkyDirections(passes: SkyLightPasses, samples: number, frame: number) {
  const { encoder, kit, view, table } = passes
  kit.ints.fill(0)
  kit.ints.set([0, 0, samples, frame])
  const group = paramsGroup(
    passes,
    'rays',
    kit.rays,
    [view.rays, table.radianceView, table.pdfView],
    (buffer) => [
      { binding: R.params, resource: { buffer } },
      { binding: R.rays, resource: { buffer: view.rays } },
      { binding: R.skyTexture, resource: table.radianceView },
      { binding: R.skyPdf, resource: table.pdfView },
    ],
  )
  const pass = encoder.beginComputePass({ label: 'Trillion3D sky light directions' })
  const groups16 = ceilDiv(SKY_RAYS_SIDE, SKY_RAYS_GROUP)
  dispatchOn(pass, kit.directions, group, groups16, groups16)
  pass.end()
}

/** The trace's words in the kit: the target's width, the image's `frame`, the rays a cell and the upscale, the cells, the rays' reach, the normal bias and the pre-exposure, the generation and
 *  the options of the geometry and the materials, the rays' start, the shadow's thickness, the strands' voxels' marching and the transmission. */
function writeTraceWords(
  rt: WebgpuPagesRuntime,
  { kit, view, plan }: SkyLightPasses,
  settings: RayTracedSkyLightSettings,
  counts: ReturnType<typeof skyLightTracedCounts>,
  width: number,
  frame: number,
) {
  const { ints, floats } = kit
  ints.fill(0)
  ints.set([width, frame, counts.samples, counts.upscale], 0)
  ints.set([0, 0, view.cells[0], view.cells[1]], 4)
  floats.set(
    [
      settings.rayTracedSkyLightMaxRayDistance * CM,
      0,
      Math.max(readShadow(rt, 'rayTracedShadowsNormalBias'), LEAST_BIAS_CM) * CM,
      preExposureOf(rt).now,
    ],
    8,
  )
  ints.set(
    [
      settings.rayTracedSkyLightDecoupleSampleGeneration ? 1 : 0,
      settings.rayTracedSkyLightTwoSidedGeometry ? 1 : 0,
      settings.rayTracedSkyLightMaterials ? 1 : 0,
      frame,
    ],
    12,
  )
  const hairVoxels = plan.hair
  floats.set(
    [
      LEAST_START,
      settings.rayTracedSkyLightMaxShadowThickness * CM,
      hairVoxels?.density ?? 0,
      hairVoxels?.stepping ?? 1,
    ],
    16,
  )
  ints.set([skyLightTracedAsk(rt)?.transmission ? 1 : 0, hairVoxels?.jitter ?? 0, 0, 0], 20)
  floats[22] = hairVoxels?.occlusion ?? 1
}

/** The trace's group: its parameters, the surfaces it reads the pixel's normal, flags and material from, the light lists, the light and openness it writes, the directions, the sky's table and
 *  the graph the rays walk. */
function traceGroup(passes: SkyLightPasses) {
  const { kit, plan, view, table, surfaces, lights, toonTables } = passes
  const { nodes, frames, worlds, tree } = plan.rays.views
  return paramsGroup(
    passes,
    'trace',
    kit.trace,
    [
      surfaces.views()[1],
      surfaces.views()[3],
      surfaces.views()[0],
      surfaces.views()[2],
      surfaces.subsurfaceView,
      lights,
      toonTables,
      view.lightView,
      view.openView,
      view.rays,
      table.radianceView,
      table.pdfView,
      nodes,
      frames,
      worlds,
      tree,
    ],
    (buffer) => [
      { binding: T.params, resource: { buffer } },
      { binding: T.normals, resource: surfaces.views()[1]! },
      { binding: T.flags, resource: surfaces.views()[3]! },
      { binding: M.base, resource: surfaces.views()[0]! },
      { binding: M.emissiveAo, resource: surfaces.views()[2]! },
      { binding: M.subsurface, resource: surfaces.subsurfaceView },
      { binding: M.lights, resource: { buffer: lights } },
      { binding: M.toon, resource: { buffer: toonTables } },
      { binding: T.light, resource: view.lightView },
      { binding: T.open, resource: view.openView },
      { binding: T.rays, resource: { buffer: view.rays } },
      { binding: T.skyTexture, resource: table.radianceView },
      { binding: T.skyPdf, resource: table.pdfView },
      ...dagReadGroupEntries(plan.rays.views),
    ],
  )
}

/** The trace's view group: the reflection's view, the first level of the depth, the lighting's view and the sky light's harmonics. */
function traceViewGroup(rt: WebgpuPagesRuntime, passes: SkyLightPasses) {
  const { device, runs, kit, reflection, hiz, plan } = passes
  const skyRead = skyLightReadOf(rt)
  return groupFor(
    device,
    runs.groups,
    'view',
    kit.view,
    [reflection.uniform, hiz, plan.lightView, skyRead.harmonics, skyRead.params],
    () => [
      { binding: REFLECTION_VIEW_BINDING, resource: { buffer: reflection.uniform } },
      ...hizLevelZeroBindEntries(REFLECTION_DEPTH_BINDING, hiz),
      { binding: REFLECTION_LIGHT_VIEW_BINDING, resource: { buffer: plan.lightView } },
      ...skyLightDiffuseBindEntries(REFLECTION_SKY_LIGHT, skyRead),
    ],
  )
}

/** The group of the strands' voxels the trace marches the rays through. */
function hairGroup(
  { device, runs, kit }: SkyLightPasses,
  { set }: NonNullable<SkyLightTracedPlan['hair']>,
) {
  return groupFor(
    device,
    runs.groups,
    'hair',
    kit.voxels,
    [set.paramsBuffer, set.nodes, set.pageIndex, set.voxels],
    () => [
      { binding: H.params, resource: { buffer: set.paramsBuffer } },
      { binding: H.nodes, resource: { buffer: set.nodes } },
      { binding: H.pageIndex, resource: { buffer: set.pageIndex } },
      { binding: H.voxels, resource: { buffer: set.voxels } },
    ],
  )
}

/** The trace over the view's cells, one thread a cell: the plan's pipeline over the graph masks, with the groups of its parameters, its view, the scene trace and, where it marches them, the
 *  strands' voxels. */
function encodeSkyTrace(rt: WebgpuPagesRuntime, passes: SkyLightPasses) {
  const { encoder, kit, plan, view } = passes
  const trace = traceGroup(passes)
  const pass = encoder.beginComputePass({ label: 'Trillion3D sky light trace' })
  pass.setPipeline(plan.pipeline)
  pass.setBindGroup(0, trace)
  pass.setBindGroup(1, traceViewGroup(rt, passes))
  pass.setBindGroup(
    SKY_TRACE_SCENE.group,
    kit.sceneGroup(kit.scene, plan.rays.sceneTrace, SKY_TRACE_SCENE.first),
  )
  if (plan.hair) pass.setBindGroup(H.group, hairGroup(passes, plan.hair))
  pass.dispatchWorkgroups(
    ceilDiv(view.cells[0], SKY_TRACE_GROUP),
    ceilDiv(view.cells[1], SKY_TRACE_GROUP),
    1,
  )
  pass.end()
}

/** The composite: the light `sky` times the pixels' diffuse colour, added into the lit image; `scale` the pixels a texel of `sky` spans a side (the cell's upscale, or 1 for the denoiser's
 *  full-resolution colour). */
function encodeSkyComposite(passes: SkyLightPasses, sky: GPUTextureView, scale: number) {
  const { encoder, kit, plan, surfaces } = passes
  kit.ints.fill(0)
  kit.floats.set([scale, 0, 0, 0], 0)
  const composite = paramsGroup(
    passes,
    'composite',
    kit.composite,
    [sky, surfaces.views()[0], surfaces.views()[3]],
    (buffer) => [
      { binding: C.sky, resource: sky },
      { binding: C.base, resource: surfaces.views()[0]! },
      { binding: C.params, resource: { buffer } },
      { binding: C.flags, resource: surfaces.views()[3]! },
    ],
  )
  const draw = encoder.beginRenderPass({
    label: 'Trillion3D sky light composite',
    colorAttachments: [loadedView(plan.hdrView)],
  })
  draw.setPipeline(kit.additive.get()!)
  draw.setBindGroup(0, composite)
  draw.draw(3)
  draw.end()
}

/**
 * THE RAY-TRACED SKY LIGHT of this image, after the lit pass: the sky's table built from the light's cube, the directions of the rays drawn
 * once in their table where the generation is decoupled, the trace over the view's pixels (one a cell of `upscale` pixels, a different one of the cell each image), the denoiser, and the
 * composite that adds the light times the pixels' diffuse colour into the lit image. Does nothing unless `skyLightDiffuseTraced` said so this image, in which case the indirect pass cut the sky's
 * diffuse; the resources of a view that stopped lighting the sky this way are let go.
 */
export function encodeSkyLightTraced(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const plan = plans.get(viewKey(rt.gpu))
  if (plan?.frame !== rt.run.frame) {
    // A view that no longer wants the rays lets its resources go; one that wants them while a pipeline compiles keeps them (and its denoiser's history).
    if (!skyLightTracedWanted(rt)) releaseSkyLightTraced(rt.gpu)
    return
  }
  const { surfaces, reflection } = rt.gpu
  const { lights, toonTables } = heldDirectLightResources()
  const hiz = rt.vis.gpuHiz?.depth()
  if (!surfaces || !reflection || !hiz || !lights || !toonTables) return
  const settings = skyLightTracedSettings(rt)
  const counts = skyLightTracedCounts(rt, device, SKY_RAYS_SIDE, settings)
  const decoupled = settings.rayTracedSkyLightDecoupleSampleGeneration
  const [width, height] = rt.gpu.targetSize
  const view = skyLightTracedViewOf(
    rt,
    device,
    width,
    height,
    counts.upscale,
    counts.samples,
    decoupled,
  )
  const table = skyTableOf(rt, device, encoder, view)
  if (!table) return
  passes.device = device
  passes.encoder = encoder
  passes.kit = skyLightTracedKit(device)
  passes.runs = skyLightRuns.of(viewKey(rt.gpu), device)
  passes.plan = plan
  passes.view = view
  passes.table = table
  passes.surfaces = surfaces
  passes.reflection = reflection
  passes.hiz = hiz
  passes.lights = lights
  passes.toonTables = toonTables
  const frame = lightingPhase(rt)
  if (decoupled) encodeSkyDirections(passes, counts.samples, frame)
  writeTraceWords(rt, passes, settings, counts, width, frame)
  encodeSkyTrace(rt, passes)

  const denoised = encodeSkyLightDenoise(rt, device, encoder, cam, view, settings)
  view.imageWeight = skyLightImageWeight(settings, counts.samples)

  // The denoiser's colour is at the full resolution; the rays' own light is read at the cell of the pixel.
  encodeSkyComposite(passes, denoised ?? view.lightView, denoised ? 1 : counts.upscale)
  letGoPasses()
}
