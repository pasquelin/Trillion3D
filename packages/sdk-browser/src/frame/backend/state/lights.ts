import type {
  EnginePagedShadow,
  PagedShadowFrameLight,
  PagedShadowRefusal,
} from '../../../modules/shadows/engine.ts'
import { pagedShadowArrived, pagedShadowUnsettled } from './pagedShadowSettle.ts'
import {
  createSceneLightStore,
  type SceneLightStore,
} from '../../../../../sdk-core/src/scene/light/store.ts'
import {
  SHADOW_CHANGE_BOXES,
  createShadowChanges,
} from '../../../../../sdk-core/src/scene/light/shadow/changes.ts'
import type { GpuLightTiles } from '../../../lighting/tiles/tiles.ts'
import { createDrawnLights, type DrawnLights } from '../../../lighting/lightDrawRange.ts'
import type { LightPatternFrame } from '../../../modules/lightPatterns/engine.ts'
import type { LightProfileFrame } from '../../../modules/lightProfiles/engine.ts'
import type { LightShapeFrame } from '../../../lighting/lightShape/frame.ts'
import type { RectLightAtlasFrame } from '../../../modules/rectLightPictures/engine.ts'
import type { AmbientCubemapFrame } from '../../../lighting/deferred/ambientCubemapFrame.ts'
import {
  createShadowMobility,
  type ShadowMobility,
} from '../../../lighting/shadows/casters/mobility.ts'
import type { RootWordsSource } from '../../../lighting/shadows/casters/rootWords.ts'
import type { CasterFeed } from '../../../lighting/shadows/casters/casterFeed.ts'
import {
  createCasterPeak,
  type PagedShadowCasterPeak,
} from '../../../lighting/shadows/casters/casterRoom.ts'
import { createFinerBoxes } from '../../../lighting/shadows/casters/finerBoxes.ts'
import type { CastChanges } from '../../../lighting/shadows/casters/castChanges.ts'
import {
  createShadowMemory,
  type ShadowMemory,
} from '../../../lighting/shadows/casters/memoryGrant.ts'

/** Direct lighting: the light store (the host's too), tile lists, and what the paged shadow maps
 *  read of the engine — the world's change boxes, the placements' words
 *  and the casters. */
export interface WebgpuLightState {
  store: SceneLightStore
  /** What moved in the world since the last frame, as boxes the paged shadow maps' invalidation
   *  reads, then consumes (`../../../modules/shadows/pagedShadow/frame/pagedShadowPlan.ts`). */
  changes: ReturnType<typeof createShadowChanges>
  /** The boxes of the clusters whose finer group came in since the last frame: the shadow pages that
   *  lack one are drawn again under them (`shadowsFollowFiner`,
   *  `../../../lighting/shadows/casters/finerBoxes.ts`). */
  finer: ReturnType<typeof createFinerBoxes>
  buffer: GPUBuffer | undefined
  /** The ranks of the directional lights in `buffer`, after their count: what the sun's pass walks
   *  (`createSunRanksBuffer`, `lightBuffer.ts`). Made and replaced with `buffer`. */
  sunRanks: GPUBuffer | undefined
  tiles: GpuLightTiles | undefined
  /** The light patterns' atlas, plan and table, made when a light wears one
   *  (`../../../modules/lightPatterns/frame.ts`). */
  lightPattern?: LightPatternFrame
  /** The light profiles' atlas and the profiles read, made when a light names one
   *  (`../../../modules/lightProfiles/frame.ts`). */
  lightProfile?: LightProfileFrame
  /** The light shapes' visualization: when its switch last toggled, and the instances' buffer (`../../../lighting/lightShape/frame.ts`). */
  lightShape?: LightShapeFrame
  /** The rectangle lights' source-texture atlas and the slot each textured light holds, made when a rect names a picture
   *  (`../../../modules/rectLightPictures/frame.ts`). */
  rectAtlas?: RectLightAtlasFrame
  /** The ambient cubemap's cube and colour, made when the image sets a cube
   *  (`../../../lighting/deferred/ambientCubemapFrame.ts`). */
  ambientCubemap?: AmbientCubemapFrame
  /** Group 0's layout of the shadow raster: the page rows, as the visibility pass binds them, less
   *  what the raster never reads (`../../../lighting/shadows/casters/pageGroup.ts`); absent while shadows are off. */
  pageLayout: GPUBindGroupLayout | undefined
  /** Which placements move: the static or dynamic cache a caster's pages are drawn in. */
  mobility: ShadowMobility
  /** A word per placement, what the raster splits its casters by and the diff of their boxes follows
   *  (`../../../lighting/shadows/casters/rootWords.ts`). */
  rootWords: GPUBuffer | undefined
  /** The shadow changes the diff of the placements' boxes appends and the invalidation reads, and
   *  what the diff remembers of each placement (`../../../lighting/shadows/casters/castChanges.ts`). */
  casts: CastChanges | undefined
  /** The clusters that cast, listed and decoded for the raster each frame
   *  (`../../../lighting/shadows/casters/casterFeed.ts`). */
  casters: CasterFeed | undefined
  /** The most casters a frame found and the room they are listed in, followed for the session
   *  (`../../../lighting/shadows/casters/casterRoom.ts`), whatever shadow set draws. */
  casterPeak: PagedShadowCasterPeak
  /** Whether the lights shine this image (`lampsShine`, the setting `directLights`), followed at the
   *  image's entry (`followLamps`): off, the buffer goes up with no light counted. */
  lampsOn: boolean
  /** How many times `lampsOn` turned: a turn is a change of the light's transport
   *  (`lightTransportEpoch`), as a light added or removed is, and writes the buffer again
   *  (`uploadedEpoch`). */
  lampsTurns: number
  uploadedEpoch: number // store revision already pushed: an image with no change writes nothing
  /** The simple lights' epoch already pushed (`SimpleLights.epoch`). */
  uploadedSimple: number
  /** What the view's draw range was last decided for, and the lights whose word changed (`drawLights`, `../../../lighting/lightDrawRange.ts`). */
  drawn: DrawnLights
  /** Contract lights kept by the last image. */
  lightsActive: number
  shadowReason: string | null // why shadows are off, when they are
  /** The shadows' memory pressure events and resolution bias (`../../../lighting/shadows/casters/memoryGrant.ts`). */
  memory: ShadowMemory
  firstFrameLogged: boolean // the first contract-lit image's configuration is logged once
  /** The paged shadow maps (`../../../modules/shadows/pagedShadow/frame/enginePagedShadow.ts`), made at the first lit frame. */
  pagedShadow?: EnginePagedShadow
  /** Why the last set asked was not made, until one is (`../../../modules/shadows/pagedShadow/frame/pagedShadowGrant.ts`). */
  pagedShadowRefusal?: PagedShadowRefusal
  /** The store's lights as the shadow maps read them, rewritten in place: the plan's, and the
   *  reserve's (`pagedShadowReserveBytes`), apart so that neither rewrites the other's while it is read
   *  (`../../../modules/shadows/pagedShadow/frame/pagedShadowPlan.ts`). */
  pagedShadowLights?: { plan: PagedShadowFrameLight[]; reserve: PagedShadowFrameLight[] }
  /** What the placements' words are written from (`../../../lighting/shadows/casters/rootWords.ts`),
   *  built once for the session. */
  mobilitySource?: RootWordsSource
}

export function createWebgpuLightState(store?: SceneLightStore): WebgpuLightState {
  return {
    store: store ?? createSceneLightStore(),
    changes: createShadowChanges(SHADOW_CHANGE_BOXES),
    finer: createFinerBoxes(),
    buffer: undefined,
    sunRanks: undefined,
    tiles: undefined,
    pageLayout: undefined,
    mobility: createShadowMobility(),
    rootWords: undefined,
    casts: undefined,
    casters: undefined,
    casterPeak: createCasterPeak(),
    lampsOn: true,
    lampsTurns: 0,
    uploadedEpoch: 0,
    uploadedSimple: -1,
    drawn: createDrawnLights(),
    lightsActive: 0,
    shadowReason: null,
    memory: createShadowMemory(),
    firstFrameLogged: false,
  }
}

/** The light's transport as the probes and the surface atlas's lighting follow it: the store's
 *  (`SceneLightStore.transportEpoch`), moved too by each turn of the lights on or off
 *  (`lampsTurns`), so what bounced of a light gone is traced again. */
export const lightTransportEpoch = ({ store, lampsTurns }: WebgpuLightState) =>
  store.transportEpoch + lampsTurns

/**
 * True while the shadows can still change what the image shows: the paged shadow maps still
 * drawing, by their own state (`pagedShadowSettle.ts`). A scene without a shadow light, or an unlit view,
 * waits for no map.
 */
export function shadowsUnsettled(lights: WebgpuLightState) {
  // The paged shadow maps: pages drawn, invalidated or uncached since the last count read back,
  // the budget feedback moving the resolution (`pagedShadowSettle.ts`).
  const pagedShadow = mapsWaitedFor(lights)
  if (!pagedShadow) return false
  // An arrival of finer clusters not told to them yet (`shadowsFollowFiner`) stales pages at a later frame.
  return lights.finer.owed || pagedShadowUnsettled(pagedShadow.settle, pagedShadow.countersOn)
}

/** True once the shadows have arrived (`pagedShadowArrived`): the maps drawn as the image asks them,
 *  whatever casters that move keep redrawing. A scene without a shadow light, or an unlit view,
 *  waits for no map. */
export function shadowsArrived(lights: WebgpuLightState) {
  const pagedShadow = mapsWaitedFor(lights)
  return !pagedShadow || pagedShadowArrived(pagedShadow.settle, pagedShadow.countersOn)
}

/** True while a barrier still waits for the shadows: until they settle at a capture's
 *  (`pictured`), which reads the image; until they arrive at a wait for pages alone. A caster that
 *  moves — a clip playing — stales its pages on every image and never lets the maps settle: a page
 *  wait waiting for that would draw its bound of images on every flush. A capture waits for the pages of the see-through surfaces too
 *  (`PagedShadowSettle.layersOwed`): seven images at most, whatever moves. */
export const shadowsAwaited = (lights: WebgpuLightState, pictured: boolean) =>
  pictured
    ? shadowsUnsettled(lights) || !!mapsWaitedFor(lights)?.settle.layersOwed
    : !shadowsArrived(lights)

/** The rank of the directional light the image's lights shine with — the one the forward readers
 *  take (`SceneLightStore.forwardDirectionalSlot`) —, −1 while they are off (`lampsOn`): the light
 *  buffer then holds none to read. */
export const shiningSunSlot = ({ store, lampsOn }: Pick<WebgpuLightState, 'store' | 'lampsOn'>) =>
  lampsOn ? store.forwardDirectionalSlot : -1

/** The paged shadow maps the image waits for: none in a scene without a shadow light, an unlit view or
 *  an image whose lights are off (`lampsOn`). */
const mapsWaitedFor = ({ store, pagedShadow, lampsOn }: WebgpuLightState) =>
  pagedShadow && store.count && !store.unlit && lampsOn ? pagedShadow : undefined
