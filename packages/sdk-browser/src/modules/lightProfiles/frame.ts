import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { readLightProfileSetting } from '../../../../sdk-core/src/contracts/lightProfileOptions.ts'
import { followAtlasModule } from '../../frame/slots/moduleFollow.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'
import { createLightProfileAtlas, type LightProfileAtlas } from './profileAtlas.ts'
import type { LightProfileResources } from '../../lighting/lightProfile/profileBindings.ts'
import { lightProfileStandIn } from '../../lighting/lightProfile/profileStandIn.ts'
import { rectAtlasStandIn } from '../../lighting/rectLightAtlas/bindings.ts'
import { rectAtlasResources } from '../rectLightPictures/engine.ts'
import {
  createLightProfileRegistry,
  createLightProfileSync,
  requestLightProfiles,
  type LightProfileRegistry,
} from './profileSync.ts'
import { slotGateRuns } from '../../session/moduleGates.ts'

/** What the frame keeps of the light profiles: the atlas, the profiles read, and the sync that follows the lights. */
export interface LightProfileFrame {
  readonly atlas: LightProfileAtlas
  readonly registry: LightProfileRegistry
  readonly sync: ReturnType<typeof createLightProfileSync>
  /** The store's profile epoch the files were last asked at: the lights are looked at again only when it moves. */
  requestedEpoch: number
  /** The files asked of the cache and not yet answered: an image drawn meanwhile is drawn again, never held. */
  loading: number
  /** The frame's own signal over the files it asks, aborted as the frame is let go (`releaseLightProfiles`): a read under way at
   *  the module's stop or the session's close stops, and its end is told nowhere. */
  readonly reads: AbortController
}

type Rt = WebgpuPagesRuntime

/** Whether the light profiles module lets the session's lamps wear their profiles: the world's word, read live
 *  (`EngineContext.lightProfilesGate`); absent — a session no world opened —, they do. The one reading the frame's step, the
 *  lit programs' key (`profiledLights`) and the session's following of the word share. */
const lightProfilesOn = (rt: Rt) => slotGateRuns(rt.context.lightProfilesGate)

/** The lights that wear a profile as the image draws them: the store's count (`profiled`), none while the module is off, so a
 *  program is asked as for a scene that names no profile. */
export const profiledLights = (rt: Rt) => (lightProfilesOn(rt) ? rt.lights.store.profiled : 0)

const frameOf = (rt: Rt, device: GPUDevice) => {
  const held = rt.lights.lightProfile
  if (held) return held
  const atlas = createLightProfileAtlas(device)
  const registry = createLightProfileRegistry()
  return (rt.lights.lightProfile = {
    atlas,
    registry,
    sync: createLightProfileSync(atlas, registry),
    requestedEpoch: -1,
    loading: 0,
    reads: new AbortController(),
  })
}

/**
 * The light profiles of an image, before the light buffer goes up: for the lights that name a profile
 * not yet held, its file asked of the cache (`EngineContext.lightProfileFile`; a host that registers its own
 * profiles has none to ask), then the atlas and the lights' slices brought up to date (`createLightProfileSync`). Nothing is
 * made, and no light is looked at, while the scene has no profiled light, nor while the light profiles module is off
 * (`lightProfilesOn`): nothing asked of the cache, no atlas, every lamp shining as one with no profile.
 */
export function encodeLightProfiles(rt: Rt, device: GPUDevice) {
  const { store } = rt.lights
  if (!lightProfilesOn(rt) || (store.profiled === 0 && !rt.lights.lightProfile)) return
  const frame = frameOf(rt, device)
  const read = rt.context.lightProfileFile
  if (read && frame.requestedEpoch !== store.profileEpoch) {
    frame.requestedEpoch = store.profileEpoch
    const { signal } = frame.reads
    const loads = requestLightProfiles(store, frame.registry, (id) => read(id, signal))
    frame.loading += loads.length
    for (const load of loads)
      load
        .catch((error) => {
          // A read the frame let go of ends where nothing waits for it: no failure to tell.
          if (signal.aborted) return
          rt.diag.diagnosticFailure('light-profile-failed', error)
          // The profile forgotten as asked (`requestLightProfiles`): the next image asks the lights again.
          frame.requestedEpoch = -1
        })
        .finally(() => frame.loading--)
  }
  frame.sync.sync(
    store,
    readLightProfileSetting(rt, 'lightProfileAtlasResolution'),
    readLightProfileSetting(rt, 'lightProfileAtlasMaxProfiles'),
    readLightProfileSetting(rt, 'lightProfileAtlasForceUpdate'),
  )
  // No light names a profile any more: the texture goes, and is made again with the next profile a light names.
  if (store.profiled === 0) frame.atlas.destroy()
}

/** Whether a profile file is still being read, or one has been read, or a setting of the atlas moved, that the lights have not been given the slice of yet: the image drawn meanwhile
 *  is drawn again (`holdWebgpuFrame`), and the next syncs the atlas. */
export const lightProfilesWaiting = (rt: Rt) => {
  const frame = rt.lights.lightProfile
  return (
    !!frame &&
    (frame.loading > 0 ||
      !frame.sync.upToDate(
        rt.lights.store,
        readLightProfileSetting(rt, 'lightProfileAtlasResolution'),
        readLightProfileSetting(rt, 'lightProfileAtlasMaxProfiles'),
      ))
  )
}

/** What a program that reads the light profiles binds, or none where the scene names no profile and no rectangle holds a picture in the atlas. */
export function lightProfileResources(rt: Rt): LightProfileResources | undefined {
  const frame = rt.lights.lightProfile
  const { store } = rt.lights
  const rect = rectAtlasResources(rt)
  const profiled = !!frame && store.profiled > 0
  if (!profiled && !rect) return undefined
  const device = rt.gpu.device!
  const profiles = profiled ? frame.atlas : lightProfileStandIn(device)
  const pictures = rect ?? rectAtlasStandIn(device)
  const { view, sampler } = profiles
  const held = resourcesHeld.get(rt)
  if (
    held?.view === view &&
    held.sampler === sampler &&
    held.rectView === pictures.view &&
    held.rectSampler === pictures.sampler
  )
    return held
  const made = { view, sampler, rectView: pictures.view, rectSampler: pictures.sampler }
  resourcesHeld.set(rt, made)
  return made
}

/** What each session's programs last bound of the light profiles: the same record while it names
 *  the same views and samplers, read by every lit pass of every image. */
const resourcesHeld = new WeakMap<Rt, LightProfileResources>()

/** Hands the atlas to the retire list and aborts the files still read for it, and forgets what the programs last bound of it — its
 *  view, retired —: the session's end, or the module's stop. */
export function releaseLightProfiles(rt: Rt) {
  const frame = rt.lights.lightProfile
  if (!frame) return
  frame.reads.abort(ABANDONED)
  frame.atlas.destroy()
  rt.lights.lightProfile = undefined
  resourcesHeld.delete(rt)
}

/** The module stopped: every lamp's slice let go (each shines as a lamp with no profile), then the atlas retired — destroyed at
 *  once by the follow (`followAtlasModule`) — and the profiles read from the cache let go with the frame's record. Whether the
 *  session held them. */
function stopLightProfiles(rt: Rt) {
  if (!rt.lights.lightProfile) return false
  const { store } = rt.lights
  for (let slot = 0; slot < store.count; slot++) store.assignLightProfile(slot, -1)
  releaseLightProfiles(rt)
  return true
}

/**
 * The light profiles module turned, or the session opened under its word (`Engine.followModule('lightProfiles')`): the session follows
 * it (`lightProfilesOn`). Off, what it holds of them given back (`stopLightProfiles`), its views drawn again once where it held
 * some — the image a scene that names no profile draws —; on, its views drawn again once where a lamp names a profile, the next
 * image asking the files the lamps name and making the atlas anew, as a session's first. Whether its image may change: the
 * module's life asks one then.
 */
export const followLightProfiles = (rt: Rt) =>
  followAtlasModule(
    rt,
    lightProfilesOn(rt),
    () => rt.lights.store.profiled > 0,
    () => stopLightProfiles(rt),
  )
