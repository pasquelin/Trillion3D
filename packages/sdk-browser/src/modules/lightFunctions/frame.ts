import {
  lightFunctionAtlasShape,
  readLightFunctionSetting as read,
  type LightFunctionField,
} from '../../../../sdk-core/src/contracts/lightFunctionOptions.ts'
import {
  lightFunctionMaterialOf,
  lightFunctionMaterialsVersion,
} from '../../../../sdk-core/src/world/material/lightFunctionMaterial.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { createLightFunctionAtlas, type LightFunctionAtlas } from './atlas.ts'
import type { AtlasFormat } from '../../lighting/lightFunction/renderWgsl.ts'
import { mapsOf } from '../../lighting/lightFunction/maps.ts'
import { graphSlotOf } from '../../lighting/lightFunction/graphSlot.ts'
import { clockMoves } from '../../materials/graph/clocks.ts'
import { followAtlasModule } from '../../frame/slots/moduleFollow.ts'
import {
  createLightFunctionPlanner,
  forgetLightFunctionPlan,
  lightsWearing,
  planLightFunctions,
  type AtlasShape,
  type LightFunctionPlan,
  type LightFunctionPlanner,
  type WearingLight,
} from './plan.ts'
import { slotGateRuns } from '../../session/moduleGates.ts'

/** The consumers of the atlas, by the setting that turns each on: the opaque lighting, the volumetric
 *  fog, the bounce's lights, the translucent layers. */
const CONSUMERS = [
  'lightFunctionDeferred',
  'lightFunctionFog',
  'lightFunctionBounce',
  'lightFunctionTranslucent',
] as const satisfies readonly LightFunctionField[]
export type LightFunctionConsumer = (typeof CONSUMERS)[number]

/** What the frame keeps of the light functions: the atlas, the planner with what its plan was made
 *  from, the plan the image used (the planner's, none before the first image), and whether the
 *  consumers bind it. */
export interface LightFunctionFrame {
  readonly atlas: LightFunctionAtlas
  readonly planner: LightFunctionPlanner
  plan?: LightFunctionPlan
  /** Whether the atlas is made and its light indices are in the light buffer. */
  active: boolean
}

type Rt = WebgpuPagesRuntime

/** Whether the light functions module runs: the world's word, read live (`EngineContext.lightFunctionsGate`); absent — a session no
 *  world opened —, it does. */
const lightFunctionsOn = (rt: Pick<Rt, 'context'>) => slotGateRuns(rt.context.lightFunctionsGate)

/** Whether the view's lamps wear their light functions: the view draws them (`ViewOverrides.lightFunctions`) and the light
 *  functions module runs. The one reading of the atlas, of the lamps the surface cache evaluates apart from it, of the fog's sun
 *  function and of the cache's figures: off, each draws as for a lamp that wears none. */
export const lightFunctionsDrawn = (rt: Pick<Rt, 'context' | 'views'>) =>
  rt.views.active.overrides.lightFunctions && lightFunctionsOn(rt)

/** Whether the atlas is wanted this image: the system on, the view drawing light functions while the module runs, a light
 *  wearing one, and a consumer asking. */
function lightFunctionsWanted(rt: Rt) {
  return (
    rt.lights.store.lightFunctionCount > 0 &&
    read(rt, 'lightFunctionAtlas') &&
    lightFunctionsDrawn(rt) &&
    consumerAsks(rt)
  )
}

/** Whether a consumer of the atlas asks it (`CONSUMERS`). */
function consumerAsks(rt: Rt) {
  for (let at = 0; at < CONSUMERS.length; at++) if (read(rt, CONSUMERS[at]!)) return true
  return false
}

/** The format of the atlas, which is also that of the shadow masks of the surface cache's lighting: the setting
 *  `lightFunctionFormat`, whether or not the atlas is made. */
export const lightFunctionFormatOf = (rt: Rt): AtlasFormat =>
  read(rt, 'lightFunctionFormat') === 'colour' ? 'colour' : 'grey'

/** The texels a side of a slot of the atlas: the detail a map of a light function is read at. */
export const lightFunctionSlotSize = (rt: Rt, device: GPUDevice) => shapeOf(rt, device).slot

/** The shape last worked out, with the settings and the device's largest texture it was worked out
 *  of: read by every image, worked out again where one moved. */
let shapeHeld:
  | { size: number; resolution: number; most: number; shape: AtlasShape }
  | undefined

/** The atlas's shape from the settings, the device's largest texture bounding the side. */
function shapeOf(rt: Rt, device: GPUDevice): AtlasShape {
  const size = read(rt, 'lightFunctionAtlasSize'),
    resolution = read(rt, 'lightFunctionSlotResolution'),
    most = device.limits.maxTextureDimension2D,
    held = shapeHeld
  if (held?.size === size && held.resolution === resolution && held.most === most)
    return held.shape
  const shape = lightFunctionAtlasShape(
    { lightFunctionAtlasSize: size, lightFunctionSlotResolution: resolution },
    most,
  )
  shapeHeld = { size, resolution, most, shape }
  return shape
}

const frameOf = (rt: Rt, device: GPUDevice) =>
  (rt.lights.lightFunction ??= {
    atlas: createLightFunctionAtlas(device, rt.run.graphClocks),
    planner: createLightFunctionPlanner(),
    active: false,
  })

/** A light that wears a light function, with the material it wears: the surface cache's pass evaluates apart from the atlas those
 *  the atlas holds no slot of (`standaloneLightFunctions`). */
export type StandaloneLight = WearingLight

/** The lights that wear a light function, in slot order, with their materials (`lightsWearing`). */
export const wearing = (rt: Rt) => lightsWearing(rt.lights.store, lightFunctionMaterialOf)

/** The version of each material whose graph's refusal was named, so that it is named once. */
const named = new WeakMap<object, number>()

/** Names a graph the atlas could not compile, once per version of its material: its slot is drawn
 *  from the material's parameters, as a material with no graph is. */
function nameRefusal(rt: Rt, material: Material) {
  const slot = graphSlotOf(material)
  if (!slot || !('error' in slot) || named.get(material) === material.version) return
  named.set(material, material.version)
  rt.diag.engineDiagnostic('light-function-graph-refused', 'A light function graph was refused', {
    reason: slot.error,
  })
}

/** At the frame's entry: starts the compile of the program of every material a light wears, so that
 *  the frames wait for it and none draws a slot before its program is there. */
export function askLightFunctionPrograms(rt: Rt, device: GPUDevice) {
  if (!lightFunctionsWanted(rt)) return
  const frame = frameOf(rt, device),
    shape = shapeOf(rt, device),
    format = lightFunctionFormatOf(rt),
    { store } = rt.lights
  // The walk of `lightsWearing` without its records: asked at every image.
  let left = store.lightFunctionCount
  for (let slot = 0; slot < store.count && left > 0; slot++) {
    const named = store.light(store.ids[slot])?.lightFunction
    if (named === undefined) continue
    left--
    const material = lightFunctionMaterialOf(named)
    if (!material) continue
    nameRefusal(rt, material)
    frame.atlas.ask(material, shape, format)
  }
}

/** Whether a map of a material a light wears is not yet read at the detail its slot shows, or a
 *  slot's graph reads a clock that moved since the view's last image (`clockMoves`: not a paused
 *  world's, nor while a reference stands them): such an image is drawn again, never held. */
export function lightFunctionsWaiting(rt: Rt) {
  const live = rt.lights.lightFunction
  return (
    (!!live?.active && (live.atlas.waiting || clockMoves(rt, live.atlas.animated))) ||
    standalonePending.has(rt)
  )
}

/** The runtimes whose last image left a light function apart from the atlas unevaluated (its program compiling, a map not yet in
 *  the colour atlas) or its maps not read at full detail: such an image is drawn again, never held. */
const standalonePending = new WeakSet<object>()

/** Records whether the surface cache's lighting left a light function apart from the atlas waiting this image. */
export function markStandalonePending(rt: Rt, pending: boolean) {
  if (pending) standalonePending.add(rt)
  else standalonePending.delete(rt)
}

/** The lights apart from the atlas last found, by the store's epoch, the version of the materials and the plan they were found
 *  under with its version: the same list until one moves, then refilled in place, its records with it. */
const standaloneHeld = new WeakMap<
  object,
  {
    epoch: number
    materials: number
    plan: LightFunctionPlan | undefined
    version: number
    lights: HeldLight[]
  }
>()

/** A light apart as the list keeps it, rewritten in place. */
type HeldLight = { -readonly [K in keyof StandaloneLight]: StandaloneLight[K] }

/** The lights apart of a view that has none: one list, shared and never written, asked at every lit image. */
const NO_STANDALONE: readonly StandaloneLight[] = Object.freeze([])

/**
 * The lights whose light function the surface cache evaluates apart from the atlas: those that wear one while the view draws
 * light functions, less those the atlas holds a slot of AND the cache reads (`lightFunctionBounce`). A light is without a slot
 * where the atlas is not made (off, no consumer, no light function drawn), where the cache is not among the atlas's readers, or
 * where a limit left the light out (`planLightFunctions`).
 */
export function standaloneLightFunctions(rt: Rt): readonly StandaloneLight[] {
  const { store } = rt.lights
  if (store.lightFunctionCount === 0 || !lightFunctionsDrawn(rt)) return NO_STANDALONE
  const plan = lightFunctionResources(rt, 'lightFunctionBounce')
    ? rt.lights.lightFunction?.plan
    : undefined
  const version = plan?.version ?? -1,
    materials = lightFunctionMaterialsVersion()
  let held = standaloneHeld.get(rt)
  if (
    held &&
    held.epoch === store.epoch &&
    held.materials === materials &&
    held.plan === plan &&
    held.version === version
  )
    return held.lights
  if (!held) standaloneHeld.set(rt, (held = { epoch: 0, materials, plan, version, lights: [] }))
  held.epoch = store.epoch
  held.materials = materials
  held.plan = plan
  held.version = version
  const { lights } = held
  let count = 0
  // The walk of `lightsWearing`, its records the list's own.
  let left = store.lightFunctionCount
  for (let slot = 0; slot < store.count && left > 0; slot++) {
    const light = store.light(store.ids[slot])
    if (light?.lightFunction === undefined) continue
    left--
    const material = lightFunctionMaterialOf(light.lightFunction)
    if (!material || (plan && plan.entryOf[slot]! > 0)) continue
    const kept = (lights[count++] ??= { slot, light, material })
    kept.slot = slot
    kept.light = light
    kept.material = material
  }
  lights.length = count
  return lights
}

/** Gives every light no light function: the atlas is not made. */
function clearIndices(rt: Rt) {
  const { store } = rt.lights
  for (let slot = 0; slot < store.count; slot++) store.assignLightFunction(slot, 0)
}

/**
 * The light functions of an image, before the light buffer goes up: the plan of which light reads
 * which entry of the table (`planLightFunctions`), the indices written into the lights' kind words,
 * and the atlas drawn. Nothing is done, and every light is given none, while the atlas is not wanted.
 */
export function encodeLightFunctions(
  rt: Rt,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const frame = rt.lights.lightFunction
  if (!lightFunctionsWanted(rt)) {
    if (frame?.active) {
      clearIndices(rt)
      frame.active = false
      forgetLightFunctionPlan(frame.planner)
    }
    return
  }
  const live = frameOf(rt, device),
    shape = shapeOf(rt, device),
    format = lightFunctionFormatOf(rt),
    maxLights = read(rt, 'lightFunctionMaxLights'),
    fog = read(rt, 'lightFunctionFog')
  live.plan = planLightFunctions(
    live.planner,
    rt.lights.store,
    shape,
    maxLights,
    cam.eye,
    fog,
    lightFunctionMaterialOf,
  )
  live.atlas.encode(encoder, live.plan, shape, format, mapsOf(rt), rt)
  live.active = true
}

/** How the atlas stands for a consumer: −1 where it reads none, else the atlas's count of changes
 *  (`LightFunctionAtlas.changes`) — what caches the light a consumer gets through it (the bounce's probes) is traced
 *  again when it moves. */
export const lightFunctionRevision = (rt: Rt, consumer: LightFunctionConsumer) =>
  lightFunctionResources(rt, consumer) ? rt.lights.lightFunction!.atlas.changes : -1

/** How the content of the atlas's slots stands for a consumer: −1 where it reads none, else how many
 *  times a slot was drawn with new content (`LightFunctionAtlas.drawnAnew`), never for a clock nor a
 *  detail — what caches the light a consumer gets through it over many images (the surface cache)
 *  settles again when it moves. */
export const lightFunctionContent = (rt: Rt, consumer: LightFunctionConsumer) =>
  lightFunctionResources(rt, consumer) ? rt.lights.lightFunction!.atlas.drawnAnew : -1

/** What a consumer binds to read the light functions, or none when it is not one that asks or the
 *  atlas is not made: the atlas, whose table is under its slots (`layout.ts`). */
export function lightFunctionResources(rt: Rt, consumer: LightFunctionConsumer) {
  const frame = rt.lights.lightFunction
  return frame?.active && read(rt, consumer) ? frame.atlas.view : undefined
}

/** Gives the atlas back — its texture and its parameters, retired with the image that may still name them — and forgets the
 *  frame's record of it, its plan and its programs with it: the session's close. */
export function releaseLightFunctions(rt: Rt) {
  rt.lights.lightFunction?.atlas.release()
  rt.lights.lightFunction = undefined
}

/**
 * The light functions module turned, or the session opened under its word (`Engine.followModule('lightFunctions')`): the session follows it
 * (`lightFunctionsOn`). Off, what it holds of them given back — every lamp's entry set to none where the atlas gave some, the atlas
 * retired and destroyed at once outside a frame (`releaseLightFunctions`) —, its views drawn again once where it held some: the image
 * of lamps that wear none; on, its views drawn again once where a lamp wears a function, the next image asking the materials'
 * programs and drawing the atlas anew, as a session's first. Whether its image may change: the module's life asks one then.
 */
export const followLightFunctions = (rt: Rt) =>
  followAtlasModule(
    rt,
    lightFunctionsOn(rt),
    () => rt.lights.store.lightFunctionCount > 0,
    () => stopLightFunctions(rt),
  )

/** The module stopped: the mark of a lamp apart from the atlas left waiting dropped — no image evaluates one while it is off, so
 *  none would clear it and a still view would be drawn again for ever —, every lamp's entry set to none where the atlas gave some,
 *  then the atlas given back, destroyed at once by the follow (`followAtlasModule`). Whether the session held it. */
function stopLightFunctions(rt: Rt) {
  standalonePending.delete(rt)
  const frame = rt.lights.lightFunction
  if (!frame) return false
  if (frame.active) clearIndices(rt)
  releaseLightFunctions(rt)
  return true
}
