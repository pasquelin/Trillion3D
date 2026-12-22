import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import {
  lightPatternAtlasShape,
  readLightPatternSetting as read,
  type LightPatternField,
} from '../../../../sdk-core/src/contracts/lightPatternOptions.ts'
import {
  lightPatternMaterialOf,
  lightPatternMaterialsVersion,
} from '../../../../sdk-core/src/world/material/lightPatternMaterial.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { createLightPatternAtlas, type LightPatternAtlas } from './atlas.ts'
import type { AtlasFormat } from '../../lighting/lightPattern/renderWgsl.ts'
import { mapsOf } from '../../lighting/lightPattern/maps.ts'
import { graphSlotOf } from '../../lighting/lightPattern/graphSlot.ts'
import { clockMoves } from '../../materials/graph/clocks.ts'
import { followAtlasModule } from '../../frame/slots/moduleFollow.ts'
import {
  createLightPatternPlanner,
  createWearingWalk,
  forgetLightPatternPlan,
  lightsWearing,
  nextWearing,
  planLightPatterns,
  startWearing,
  type AtlasShape,
  type LightPatternPlan,
  type LightPatternPlanner,
  type WearingWalk,
  type WearingLight,
} from './plan.ts'
import { slotGateRuns } from '../../session/moduleGates.ts'

/** The consumers of the atlas, by the setting that turns each on: the opaque lighting, the volumetric
 *  fog, the bounce's lights, the translucent layers. */
const CONSUMERS = [
  'lightPatternDeferred',
  'lightPatternFog',
  'lightPatternBounce',
  'lightPatternTranslucent',
] as const satisfies readonly LightPatternField[]
export type LightPatternConsumer = (typeof CONSUMERS)[number]

/** What the frame keeps of the light patterns: the atlas, the planner with what its plan was made
 *  from, the plan the image used (the planner's, none before the first image), and whether the
 *  consumers bind it. */
export interface LightPatternFrame {
  readonly atlas: LightPatternAtlas
  readonly planner: LightPatternPlanner
  plan?: LightPatternPlan
  /** The walk of the lamps `askLightPatternPrograms` refills at each image: the frame's own, so that nothing outlives it. */
  asking?: WearingWalk
  /** Whether the atlas is made and its light indices are in the light buffer. */
  active: boolean
}

type Rt = WebgpuPagesRuntime

/** Whether the light patterns module runs: the world's word, read live (`EngineContext.lightPatternsGate`); absent — a session no
 *  world opened —, it does. */
const lightPatternsOn = (rt: Pick<Rt, 'context'>) => slotGateRuns(rt.context.lightPatternsGate)

/** Whether the view's lamps wear their light patterns: the view draws them (`ViewOverrides.lightPatterns`) and the light
 *  patterns module runs. The one reading of the atlas, of the lamps the surface atlas evaluates apart from it, of the fog's sun
 *  function and of the cache's figures: off, each draws as for a lamp that wears none. */
export const lightPatternsDrawn = (rt: Pick<Rt, 'context' | 'views'>) =>
  rt.views.active.overrides.lightPatterns && lightPatternsOn(rt)

/** Whether the atlas is wanted this image: the system on, the view drawing light patterns while the module runs, a light
 *  wearing one, and a consumer asking. */
function lightPatternsWanted(rt: Rt) {
  return (
    rt.lights.store.lightPatternCount > 0 &&
    read(rt, 'lightPatternAtlas') &&
    lightPatternsDrawn(rt) &&
    consumerAsks(rt)
  )
}

/** Whether a consumer of the atlas asks it (`CONSUMERS`). */
function consumerAsks(rt: Rt) {
  for (let at = 0; at < CONSUMERS.length; at++) if (read(rt, CONSUMERS[at]!)) return true
  return false
}

/** The format of the atlas, which is also that of the shadow masks of the surface atlas's lighting: the setting
 *  `lightPatternFormat`, whether or not the atlas is made. */
export const lightPatternFormatOf = (rt: Rt): AtlasFormat =>
  read(rt, 'lightPatternFormat') === 'colour' ? 'colour' : 'grey'

/** The texels a side of a slot of the atlas: the detail a map of a light pattern is read at. */
export const lightPatternSlotSize = (rt: Rt, device: GPUDevice) => shapeOf(rt, device).slot

/** The shape last worked out, with the settings and the device's largest texture it was worked out
 *  of: read by every image, worked out again where one moved. */
let shapeHeld: { size: number; resolution: number; most: number; shape: AtlasShape } | undefined

/** The atlas's shape from the settings, the device's largest texture bounding the side. */
function shapeOf(rt: Rt, device: GPUDevice): AtlasShape {
  const size = read(rt, 'lightPatternAtlasSize'),
    resolution = read(rt, 'lightPatternSlotResolution'),
    most = device.limits.maxTextureDimension2D,
    held = shapeHeld
  if (held?.size === size && held.resolution === resolution && held.most === most) return held.shape
  const shape = lightPatternAtlasShape(
    { lightPatternAtlasSize: size, lightPatternSlotResolution: resolution },
    most,
  )
  shapeHeld = { size, resolution, most, shape }
  return shape
}

const frameOf = (rt: Rt, device: GPUDevice) =>
  (rt.lights.lightPattern ??= {
    atlas: createLightPatternAtlas(device, rt.run.graphClocks),
    planner: createLightPatternPlanner(),
    active: false,
  })

/** A light that wears a light pattern, with the material it wears: the surface atlas's pass evaluates apart from the atlas those
 *  the atlas holds no slot of (`standaloneLightPatterns`). */
export type StandaloneLight = WearingLight

/** The lights that wear a light pattern, in slot order, with their materials (`lightsWearing`). */
export const wearing = (rt: Rt) => lightsWearing(rt.lights.store, lightPatternMaterialOf)

/** The version of each material whose graph's refusal was named, so that it is named once. */
const named = new WeakMap<object, number>()

/** Names a graph the atlas could not compile, once per version of its material: its slot is drawn
 *  from the material's parameters, as a material with no graph is. */
function nameRefusal(rt: Rt, material: Material) {
  const slot = graphSlotOf(material)
  if (!slot || !('error' in slot) || named.get(material) === material.version) return
  named.set(material, material.version)
  rt.diag.engineDiagnostic('light-pattern-graph-refused', 'A light pattern graph was refused', {
    reason: slot.error,
  })
}

/** At the frame's entry: starts the compile of the program of every material a light wears, so that
 *  the frames wait for it and none draws a slot before its program is there. A light that joins or
 *  changes at run time waited for it before (`lightPatternLanding`): the frames find it made. */
export function askLightPatternPrograms(rt: Rt, device: GPUDevice) {
  if (!lightPatternsWanted(rt)) return
  const frame = frameOf(rt, device),
    shape = shapeOf(rt, device),
    format = lightPatternFormatOf(rt),
    { store } = rt.lights
  // Asked at every image: the frame's walk is refilled in place.
  const walk = startWearing((frame.asking ??= createWearingWalk()), store)
  while (nextWearing(walk, store, lightPatternMaterialOf)) {
    const { material } = walk
    nameRefusal(rt, material)
    frame.atlas.ask(material, shape, format)
  }
}

/** The compile in flight of the program of the pattern `light` wears, a light the image does not hold
 *  yet, where the image would draw it: started, no frame waiting (`lightProgramsLand`). */
export function lightPatternLanding(rt: Rt, device: GPUDevice, { lightPattern }: SceneLight) {
  if (lightPattern === undefined || !read(rt, 'lightPatternAtlas')) return undefined
  const material = lightPatternMaterialOf(lightPattern)
  if (!material || !lightPatternsDrawn(rt) || !consumerAsks(rt)) return undefined
  return frameOf(rt, device).atlas.landing(material, shapeOf(rt, device), lightPatternFormatOf(rt))
}

/** Whether a map of a material a light wears is not yet read at the detail its slot shows, or a
 *  slot's graph reads a clock that moved since the view's last image (`clockMoves`: not a paused
 *  world's, nor while a reference stands them): such an image is drawn again, never held. */
export function lightPatternsWaiting(rt: Rt) {
  const live = rt.lights.lightPattern
  return (
    (!!live?.active && (live.atlas.waiting || clockMoves(rt, live.atlas.animated))) ||
    standalonePending.has(rt)
  )
}

/** The runtimes whose last image left a light pattern apart from the atlas unevaluated (its program compiling, a map not yet in
 *  the colour atlas) or its maps not read at full detail: such an image is drawn again, never held. */
const standalonePending = new WeakSet<object>()

/** Records whether the surface atlas's lighting left a light pattern apart from the atlas waiting this image. */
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
    plan: LightPatternPlan | undefined
    version: number
    lights: HeldLight[]
    /** The walk the list is found by, refilled in place. */
    walk: WearingWalk
  }
>()

/** A light apart as the list keeps it, rewritten in place. */
type HeldLight = { -readonly [K in keyof StandaloneLight]: StandaloneLight[K] }

/** The lights apart of a view that has none: one list, shared and never written, asked at every lit image. */
const NO_STANDALONE: readonly StandaloneLight[] = Object.freeze([])

/**
 * The lights whose light pattern the surface atlas evaluates apart from the atlas: those that wear one while the view draws
 * light patterns, less those the atlas holds a slot of AND the cache reads (`lightPatternBounce`). A light is without a slot
 * where the atlas is not made (off, no consumer, no light pattern drawn), where the cache is not among the atlas's readers, or
 * where a limit left the light out (`planLightPatterns`).
 */
export function standaloneLightPatterns(rt: Rt): readonly StandaloneLight[] {
  const { store } = rt.lights
  if (store.lightPatternCount === 0 || !lightPatternsDrawn(rt)) return NO_STANDALONE
  const plan = lightPatternResources(rt, 'lightPatternBounce')
    ? rt.lights.lightPattern?.plan
    : undefined
  const version = plan?.version ?? -1,
    materials = lightPatternMaterialsVersion()
  let held = standaloneHeld.get(rt)
  if (
    held &&
    held.epoch === store.epoch &&
    held.materials === materials &&
    held.plan === plan &&
    held.version === version
  )
    return held.lights
  if (!held)
    standaloneHeld.set(
      rt,
      (held = { epoch: -1, materials, plan, version, lights: [], walk: createWearingWalk() }),
    )
  // An epoch no store has while the list is walked: a walk that throws leaves nothing found, and is walked again.
  held.epoch = -1
  const { lights } = held
  let count = 0
  // The walk's records are the list's own.
  const walk = startWearing(held.walk, store)
  while (nextWearing(walk, store, lightPatternMaterialOf)) {
    const { slot, light, material } = walk
    if (plan && plan.entryOf[slot]! > 0) continue
    const kept = (lights[count++] ??= { slot, light, material })
    kept.slot = slot
    kept.light = light
    kept.material = material
  }
  lights.length = count
  // What the list was found under, written once it is whole.
  held.epoch = store.epoch
  held.materials = materials
  held.plan = plan
  held.version = version
  return lights
}

/** Gives every light no light pattern: the atlas is not made. */
function clearIndices(rt: Rt) {
  const { store } = rt.lights
  for (let slot = 0; slot < store.count; slot++) store.assignLightPattern(slot, 0)
}

/**
 * The light patterns of an image, before the light buffer goes up: the plan of which light reads
 * which entry of the table (`planLightPatterns`), the indices written into the lights' kind words,
 * and the atlas drawn. Nothing is done, and every light is given none, while the atlas is not wanted.
 */
export function encodeLightPatterns(
  rt: Rt,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const frame = rt.lights.lightPattern
  if (!lightPatternsWanted(rt)) {
    if (frame?.active) {
      clearIndices(rt)
      frame.active = false
      forgetLightPatternPlan(frame.planner)
    }
    return
  }
  const live = frameOf(rt, device),
    shape = shapeOf(rt, device),
    format = lightPatternFormatOf(rt),
    maxLights = read(rt, 'lightPatternMaxLights'),
    fog = read(rt, 'lightPatternFog')
  live.plan = planLightPatterns(
    live.planner,
    rt.lights.store,
    shape,
    maxLights,
    cam.eye,
    fog,
    lightPatternMaterialOf,
  )
  live.atlas.encode(encoder, live.plan, shape, format, mapsOf(rt), rt)
  live.active = true
}

/** How the atlas stands for a consumer: −1 where it reads none, else the atlas's count of changes
 *  (`LightPatternAtlas.changes`) — what caches the light a consumer gets through it (the bounce's probes) is traced
 *  again when it moves. */
export const lightPatternRevision = (rt: Rt, consumer: LightPatternConsumer) =>
  lightPatternResources(rt, consumer) ? rt.lights.lightPattern!.atlas.changes : -1

/** How the content of the atlas's slots stands for a consumer: −1 where it reads none, else how many
 *  times a slot was drawn with new content (`LightPatternAtlas.drawnAnew`), never for a clock nor a
 *  detail — what caches the light a consumer gets through it over many images (the surface atlas)
 *  settles again when it moves. */
export const lightPatternContent = (rt: Rt, consumer: LightPatternConsumer) =>
  lightPatternResources(rt, consumer) ? rt.lights.lightPattern!.atlas.drawnAnew : -1

/** What a consumer binds to read the light patterns, or none when it is not one that asks or the
 *  atlas is not made: the atlas, whose table is under its slots (`layout.ts`). */
export function lightPatternResources(rt: Rt, consumer: LightPatternConsumer) {
  const frame = rt.lights.lightPattern
  return frame?.active && read(rt, consumer) ? frame.atlas.view : undefined
}

/** Gives the atlas back — its texture and its parameters, retired with the image that may still name them — and forgets the
 *  frame's record of it, its plan and its programs with it: the session's close. */
export function releaseLightPatterns(rt: Rt) {
  rt.lights.lightPattern?.atlas.release()
  rt.lights.lightPattern = undefined
}

/**
 * The light patterns module turned, or the session opened under its word (`Engine.followModule('lightPatterns')`): the session follows it
 * (`lightPatternsOn`). Off, what it holds of them given back — every lamp's entry set to none where the atlas gave some, the atlas
 * retired and destroyed at once outside a frame (`releaseLightPatterns`) —, its views drawn again once where it held some: the image
 * of lamps that wear none; on, its views drawn again once where a lamp wears a function, the next image asking the materials'
 * programs and drawing the atlas anew, as a session's first. Whether its image may change: the module's life asks one then.
 */
export const followLightPatterns = (rt: Rt) =>
  followAtlasModule(
    rt,
    lightPatternsOn(rt),
    () => rt.lights.store.lightPatternCount > 0,
    () => stopLightPatterns(rt),
  )

/** The module stopped: the mark of a lamp apart from the atlas left waiting dropped — no image evaluates one while it is off, so
 *  none would clear it and a still view would be drawn again for ever —, every lamp's entry set to none where the atlas gave some,
 *  then the atlas given back, destroyed at once by the follow (`followAtlasModule`). Whether the session held it. */
function stopLightPatterns(rt: Rt) {
  standalonePending.delete(rt)
  const frame = rt.lights.lightPattern
  if (!frame) return false
  if (frame.active) clearIndices(rt)
  releaseLightPatterns(rt)
  return true
}
