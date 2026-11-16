import { settingsWatch } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { SettingValues } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { IMAGE_EFFECTS_RULES } from '../../../../sdk-core/src/modules/sky/engine.ts'
import { lightShaftOf } from '../../../../sdk-core/src/scene/light/lightShafts.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { LIGHT_BUFFER_AT } from '../../frame/backend/state/lightBufferLayout.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { litImageShown } from '../../frame/prepare/lit.ts'
import { previousCameraOf } from '../../frame/backend/state/previousCamera.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { taaRenderMatrix, taaRenderProjection } from '../../post/taa/frame.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { budgetRefused } from '../../gpu/core/deviceLedger.ts'
import { createLightShaftDraw, type LightShaftDraw } from './draw.ts'
import { lightShaftOrigin, type HeldLightShaftOrigin } from './layout.ts'
import {
  LIGHT_SHAFT_MASK_BLOCK_AT,
  LIGHT_SHAFT_MASK_FLOATS,
  writeLightShaftMaskSlots,
} from './mask.ts'
import {
  createLightShaftPlan,
  planLightShafts,
  type LightShaftChain,
  type LightShaftLightInput,
  type LightShaftPlan,
  type LightShaftPlanInput,
} from './plan.ts'
import {
  lightShaftPrograms,
  type LightShaftProgramName,
  type LightShaftPrograms,
} from './programs.ts'
import { drawLightShaftChain, type LightShaftFrame } from './run.ts'
import {
  createLightShaftTargets,
  type LightShaftImages,
  type LightShaftTargets,
} from './targets.ts'
import { shaftTemporal, type ShaftTemporal } from './temporal.ts'
import type { LightShaftLight } from '../../../../sdk-core/src/scene/light/lightShaftRules.ts'

/** `T` whose fields are written in place. */
type Written<T> = { -readonly [K in keyof T]: T[K] }

/** A light asking for shafts as this image found it, written in place by each (`lightsOf`). */
interface HeldLight extends LightShaftLightInput {
  settings: LightShaftLight
  readonly origin: HeldLightShaftOrigin
}

/** What a view keeps of its light shafts (`WebgpuGpuState.lightShafts`): the settings it watches, the
 *  images and histories the chains draw with, the draws, this image's lights, plan and frame — each
 *  written in place by every image, so that an image drawn as the one before allocates nothing —,
 *  and the mask the fog reads (`contractLight.ts`): none while the image drew none. */
export interface LightShaftsGpu {
  readonly watch: ReturnType<typeof settingsWatch<typeof IMAGE_EFFECTS_RULES>>
  readonly targets: LightShaftTargets
  readonly draw: LightShaftDraw
  /** The directional lights asking for shafts this image, the first `count`, in the order the
   *  store holds them, and their ids. */
  readonly lights: HeldLight[]
  readonly ids: string[]
  count: number
  /** The plan of the chains made from them (`planLightShafts`). */
  readonly plan: LightShaftPlan
  /** The frame the chains are drawn in, made by the first image that draws them; its temporal
   *  part, made by the first that filters them. */
  frame?: Written<LightShaftFrame>
  temporal?: ShaftTemporal
  /** Whether this image draws them: its frame and plan are this image's. */
  drawn: boolean
  mask?: GPUTextureView
  readonly bytes: number
  dispose(): void
}

type ImageEffects = SettingValues<typeof IMAGE_EFFECTS_RULES>

/** A view's light shafts with nothing drawn yet, on `device`. */
function createLightShafts(device: GPUDevice): LightShaftsGpu {
  const targets = createLightShaftTargets(device)
  const state: LightShaftsGpu = {
    watch: settingsWatch(IMAGE_EFFECTS_RULES),
    targets,
    draw: createLightShaftDraw(device),
    lights: [],
    ids: [],
    count: 0,
    plan: createLightShaftPlan(),
    drawn: false,
    get bytes() {
      return targets.bytes
    },
    dispose() {
      targets.dispose()
      state.drawn = false
      // What named the images and the encoder of a past image goes with them.
      state.frame = state.temporal = state.mask = undefined
    },
  }
  return state
}

const projection = new Float64Array(16)
const maskWords = new Float32Array(LIGHT_SHAFT_MASK_FLOATS)
/** The target's and the view's sizes of this image, written in place. */
const allocated = { width: 0, height: 0 },
  viewSize = { width: 0, height: 0 }
/** The direction a directional light with none shines in. */
const DOWN = [0, -1, 0] as const
/** What the plan is made from, made by the first image and written over by each. */
let planInput: Written<LightShaftPlanInput> | undefined

/** Whether this image can draw shafts: a lit view that keeps them (`ViewOverrides.lightShafts`),
 *  its lit image and depth drawn. */
function runsIn(rt: WebgpuPagesRuntime) {
  const { gpu, run, views } = rt
  const { overrides } = views.active
  return (
    !!gpu.device &&
    !!gpu.hdrView &&
    !!gpu.depthView &&
    run.depthDrawn &&
    overrides.lightShafts &&
    overrides.lighting &&
    litImageShown(rt) &&
    drawsLit(run.diagnostic)
  )
}

/** The light shaft settings of the light in `slot` of the store where it is a directional light
 *  that asks for shafts, else none. */
function askingAt(store: WebgpuPagesRuntime['lights']['store'], slot: number) {
  const light = store.light(store.ids[slot])
  if (light?.kind !== 'directional') return undefined
  const settings = lightShaftOf(light)
  return settings.shaftOcclusion || settings.shaftBloom ? settings : undefined
}

/** Whether a light of the store asks for shafts (`askingAt`): what makes a view's shafts. */
function anyAsking(rt: WebgpuPagesRuntime) {
  const { store } = rt.lights
  for (let slot = 0; slot < store.count; slot++) if (askingAt(store, slot)) return true
  return false
}

/** The directional lights that ask for shafts, with where each stands in the view, written into
 *  `state`'s lights and ids. Allocation-free once as many lights asked before. */
function lightsOf(rt: WebgpuPagesRuntime, cam: EngineCamera, state: LightShaftsGpu) {
  const { store } = rt.lights
  const matrix = taaRenderMatrix(rt, cam)
  viewSize.width = rt.gpu.targetSize[0]
  viewSize.height = rt.gpu.targetSize[1]
  let count = 0
  for (let slot = 0; slot < store.count; slot++) {
    const settings = askingAt(store, slot)
    if (!settings) continue
    const light = store.light(store.ids[slot])!
    const held = (state.lights[count] ??= { settings, origin: { w: 0, pixel: [0, 0] } })
    held.settings = settings
    lightShaftOrigin(matrix, cam.eye, settings, light.direction ?? DOWN, viewSize, held.origin)
    state.ids[count++] = light.id
  }
  state.count = count
}

/** The key of the history a chain filters over time with: the view's for the occlusion, the light's
 *  own for a bloom. None for a chain that is not filtered. */
function historyKeyOf(chain: LightShaftChain, ids: readonly string[]) {
  if (!chain.filtered) return undefined
  return chain.technique === 'occlusion' ? 'occlusion' : ids[chain.light]
}

/** Each program's bit, so that a program a step of several chains draws with is asked once. */
const PROGRAM_BIT: Record<LightShaftProgramName, number> = {
  occlusion: 1,
  bloom: 2,
  blur: 4,
  finish: 8,
  apply: 16,
  temporal: 32,
}

/** The programs the first `count` of `chains` draw with, each asked of the device once, those
 *  `asked` holds already left: the bits of those asked, `-1` where one is not compiled. */
function chainProgramsReady(
  programs: LightShaftPrograms,
  chains: readonly LightShaftChain[],
  count: number,
  asked: number,
) {
  for (let at = 0; at < count; at++) {
    const { steps, stepCount } = chains[at]
    for (let s = 0; s < stepCount; s++) {
      const step = steps[s]
      const name = step.kind === 'pass' ? step.pass : 'temporal'
      const bit = PROGRAM_BIT[name]
      if (asked & bit) continue
      asked |= bit
      if (!programs.ready(name)) return -1
    }
  }
  return asked
}

/** The histories the first `count` of `chains` filter with, made at the plan's size. */
function historiesFor(
  state: LightShaftsGpu,
  chains: readonly LightShaftChain[],
  count: number,
) {
  for (let at = 0; at < count; at++) {
    const key = historyKeyOf(chains[at], state.ids)
    if (key) state.targets.history(key, state.plan.sizes)
  }
}

/** The frame the image's chains are drawn in, `state`'s, written in place: made by the first image
 *  that draws them. */
function frameOf(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  state: LightShaftsGpu,
  programs: LightShaftPrograms,
  images: LightShaftImages,
  quality: ImageEffects,
) {
  const { gpu } = rt
  const pre = preExposureOf(rt)
  const temporal = shaftTemporal(gpu.temporal, cam, pre, state.temporal)
  if (temporal) state.temporal = temporal
  const frame = (state.frame ??= {
    encoder,
    programs,
    targets: state.targets,
    draw: state.draw,
    images,
    sizes: state.plan.sizes,
    lit: gpu.hdrView!,
    depth: gpu.depthView!,
    quality,
    projection,
    exposure: pre.shown,
    cameras: { frame: rt.run.frame, before: previousCameraOf(rt) },
    temporal,
  })
  frame.encoder = encoder
  frame.programs = programs
  frame.images = images
  frame.lit = gpu.hdrView!
  frame.depth = gpu.depthView!
  frame.quality = quality
  frame.projection = taaRenderProjection(rt, cam, projection)
  frame.exposure = pre.shown
  frame.cameras.frame = rt.run.frame
  frame.cameras.before = previousCameraOf(rt)
  frame.temporal = temporal
  return frame
}

/** Whether the image's shafts are drawn, their plan and frame `state`'s, written in place: none
 *  where no chain is planned, the programs are not compiled or the memory budget refuses the
 *  images. */
function imageOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  state: LightShaftsGpu,
  quality: ImageEffects,
) {
  const { gpu } = rt
  const environment = rt.lights.store.environment
  allocated.width = gpu.allocatedSize[0]
  allocated.height = gpu.allocatedSize[1]
  // Made by the first image, written over by each.
  const input = (planInput ??= {
    quality,
    allocated,
    view: viewSize,
    lights: state.lights,
    count: state.count,
    temporal: false,
  })
  input.quality = quality
  input.lights = state.lights
  input.count = state.count
  input.temporal = !!gpu.temporal?.frame.active
  const plan = planLightShafts(input, state.plan)
  // The mask is read by the fog and the haze alone: with neither, nothing is drawn for it.
  if (!(environment?.fog || environment?.atmosphere)) plan.occlusions = 0
  const programs = lightShaftPrograms(device)
  if (!plan.occlusions && !plan.blooms) return false
  const asked = chainProgramsReady(programs, plan.occlusion, plan.occlusions, 0)
  if (asked < 0 || chainProgramsReady(programs, plan.bloom, plan.blooms, asked) < 0) return false
  // The images and the histories are made where the device's memory budget leaves room.
  let images: LightShaftImages
  try {
    images = state.targets.imagesFor(plan.sizes)
    historiesFor(state, plan.occlusion, plan.occlusions)
    historiesFor(state, plan.bloom, plan.blooms)
  } catch (error) {
    if (budgetRefused(error)) return false
    throw error
  }
  frameOf(rt, encoder, cam, state, programs, images, quality)
  return true
}

/**
 * The light shafts' occlusion of the image (`encodeLightShaftOcclusion`), drawn before the lighting
 * resolve lays the fog: for each directional light in front of the eye that asks for it, a chain
 * ends in the one mask the fog's inscattering is multiplied by (`lightShaftMask`,
 * `../../../lighting/fog/readWgsl.ts`), the last light's remaining; the bounds of its reads are
 * written into the fog's view block. Opens the image's shafts: its plan serves the bloom
 * (`encodeLightShaftBloom`) too. An image that draws none leaves the fog unmasked. An image drawn as
 * the one before allocates nothing.
 */
export function encodeLightShaftOcclusion(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const { gpu } = rt
  const state = gpu.lightShafts
  if (state) {
    state.drawn = false
    state.mask = undefined
  }
  if (!runsIn(rt)) return state?.dispose()
  // The sun of the sky module is a light like another, carrying its shaft fields (`SunPart.shafts`):
  // with no light asking for shafts, nothing is made, planned or encoded.
  if (!anyAsking(rt)) return state?.dispose()
  const held = (gpu.lightShafts ??= createLightShafts(device))
  const quality = held.watch.read(rt.context)
  if (!quality.lightShafts) return held.dispose()
  lightsOf(rt, cam, held)
  held.targets.begin()
  held.drawn = imageOf(rt, device, encoder, cam, held, quality)
  if (!held.drawn) return
  const { plan, frame } = held
  let loadMask = false
  for (let at = 0; at < plan.occlusions; at++) {
    const chain = plan.occlusion[at]
    const key = historyKeyOf(chain, held.ids)
    const history = key ? held.targets.history(key, plan.sizes) : undefined
    drawLightShaftChain(frame!, chain, held.lights[chain.light], history, loadMask)
    loadMask = true
  }
  const buffer = rt.lights.buffer
  if (!loadMask || !buffer) return
  held.mask = frame!.images.mask
  device.queue.writeBuffer(
    buffer,
    LIGHT_BUFFER_AT.fogView + LIGHT_SHAFT_MASK_BLOCK_AT,
    writeLightShaftMaskSlots(maskWords, plan.sizes),
  )
}

/**
 * The light shafts' bloom of the image (`encodeLightShaftBloom`), drawn after the translucent
 * surfaces and before the temporal pass reads the lit image: for each directional light in front of
 * the eye that asks for it, a chain ends added onto the lit image. A light's bloom is filtered over
 * time with a history of its own, which a light gone from the scene takes with it. The image the
 * shafts are drawn in is the lit image: this engine draws no translucency apart from it, which is
 * the only other image the reference's switch (off by default) could send them to.
 */
export function encodeLightShaftBloom(rt: WebgpuPagesRuntime) {
  const state = rt.gpu.lightShafts
  if (!state?.drawn) return
  const { plan, frame } = state
  state.targets.keepHistories(state.ids, state.count)
  for (let at = 0; at < plan.blooms; at++) {
    const chain = plan.bloom[at]
    const key = historyKeyOf(chain, state.ids)
    const history = key ? state.targets.history(key, plan.sizes) : undefined
    drawLightShaftChain(frame!, chain, state.lights[chain.light], history, true)
  }
  state.drawn = false
}

/** The light shafts of a view given back. */
export function disposeLightShafts(gpu: { lightShafts?: LightShaftsGpu }) {
  gpu.lightShafts?.dispose()
  gpu.lightShafts = undefined
}
