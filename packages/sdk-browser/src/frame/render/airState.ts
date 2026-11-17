import { settingsWatch } from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  SKY_QUALITY_RULES,
  type SkyQualityOptions,
  type SkyQualityValues,
} from '../../../../sdk-core/src/modules/sky/engine.ts'
import { airShapeKey, airShapeOf, type AirShape } from '../../lighting/atmosphere/shape.ts'
import type { AirShadowMaps } from '../../lighting/atmosphere/bindings.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/**
 * WHAT THE AIR HOLDS PER RUNTIME, which the atmosphere's encoding (`encodeAtmosphere.ts`), the
 * clouds and the sky light share: the quality settings it watches, the shape they make of its
 * programs, and what the clouds and the sky light ask of it.
 */

/** What the clouds and the sky light ask of the air, written before the image encodes it: the
 *  volumes of the haze's light and the air's apart (the clouds that fade each in at a distance of
 *  its own), the haze all around the capture's place (the clouds a capture draws), and the place the
 *  sky is captured from, scene metres — the sky light's, the eye's height over the origin where
 *  none is given. Each rests until it is written again. */
interface AirRequests {
  separate: boolean
  capture360: boolean
  capturePosition?: readonly [number, number, number]
}

/** What the air holds per runtime: the quality settings it watches, the shape they make, and what
 *  is asked of it. */
interface AirState {
  readonly watch: ReturnType<typeof settingsWatch<typeof SKY_QUALITY_RULES>>
  readonly requests: AirRequests
  /** Whether the image before projected shadow maps, which the air of this one reads the pages of (`previousMapsOf`). */
  shadowed?: boolean
  /** The image `maps` were chosen for, and the shadow maps the air of that image reads. */
  mapsFrame?: number
  maps?: AirShadowMaps
  quality?: SkyQualityValues
  /** The settings a still world was last woken for (`followSkyQuality`): a frame held on an answer reads them again, one write wakes it once. */
  followed?: SkyQualityValues
  /** The shape the air is drawn under, and its key: what the atmosphere's work in place, the
   *  clouds and the sky light's capture are made over. */
  shape?: AirShape
  key?: string
  /** The shape the settings made since, where the atmosphere's work over `shape` stands: compiled
   *  aside meanwhile, the air drawn under `shape`, and taken once it landed
   *  (`takeNextAirShape`, `askAtmosphere`). */
  next?: { shape: AirShape; key: string }
}

const states = new WeakMap<WebgpuPagesRuntime, AirState>()

/** The air's state in `rt`, its quality settings read again where they moved (the session's
 *  context holds them; a context holding none gives the defaults). A shape they make anew is taken
 *  at once where no atmosphere's work stands; else it waits aside (`AirState.next`), so the air, the
 *  clouds and the capture go on under the shape drawn until the work over the new one landed. */
export function airStateOf(rt: WebgpuPagesRuntime) {
  let state = states.get(rt)
  if (!state) {
    state = {
      watch: settingsWatch(SKY_QUALITY_RULES),
      requests: { separate: false, capture360: false },
    }
    states.set(rt, state)
  }
  // Read at every ask, a stamp's look where nothing was written (`settingsWatch`): a write between
  // two images reaches the next reader, where the reading kept for an image's number held what an
  // ask after that image (a barrier's, `deviceAnswer`) read, and a sky light held at the page's
  // write took the settings before it (`applySkyToRuntime`).
  const values = state.watch.read(rt.context as SkyQualityOptions)
  if (state.watch.moved || !state.shape) {
    state.quality = { ...values }
    const shape = airShapeOf(values, rt.setup.fogSphere),
      key = airShapeKey(shape)
    state.next = undefined
    if (state.shape && rt.gpu.atmosphere && key !== state.key) state.next = { shape, key }
    else {
      state.shape = shape
      state.key = key
    }
  }
  return state as AirState & { quality: SkyQualityValues; shape: AirShape; key: string }
}

/** The shape the settings made, waiting aside (`AirState.next`), taken as the one the air is
 *  drawn under: the atmosphere's work over it landed, or none stands. Nothing while none waits. */
export function takeNextAirShape(state: AirState) {
  const { next } = state
  if (!next) return
  state.shape = next.shape
  state.key = next.key
  state.next = undefined
}

/** What the clouds and the sky light ask of the air in `rt` (`AirRequests`): written by them each
 *  image, ahead of the encoding. */
export const airRequests = (rt: WebgpuPagesRuntime) => airStateOf(rt).requests

/** Follows the sky's quality settings at the frame's entry, before the frame is held: a setting written to a still world reaches the
 *  image that follows, which only an image drawn reads (`followSkyModule`). Every view's: the entry that reads the settings is the frame's
 *  first, a mirror or a face of the sky meshes where the scene has them. */
export function followSkyQuality(rt: WebgpuPagesRuntime) {
  const state = airStateOf(rt)
  if (state.followed === state.quality) return
  state.followed = state.quality
  rt.run.gate.resourcesChanged(CAUSE.skyQuality)
}

/** Whether the scene has an atmosphere that is on: declared, and not turned off by the quality
 *  settings (`atmosphereOn`). Where it is not, the clouds stand on the planet of no atmosphere
 *  (`airlessPlanet`). */
export const atmosphereDeclared = (rt: WebgpuPagesRuntime) =>
  !!rt.lights.store.environment?.atmosphere && airStateOf(rt).quality.atmosphereOn

/** The shape the air's programs of `rt` are made under: what the quality settings make of the air,
 *  whether or not an atmosphere is shown — the clouds' programs are made under it too. */
export const airShapeOfRuntime = (rt: WebgpuPagesRuntime) => airStateOf(rt).shape
