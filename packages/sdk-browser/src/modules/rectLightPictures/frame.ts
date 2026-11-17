import type { HostImage } from '../../../../sdk-core/src/contracts/hostImage.ts'
import { readRectLightAtlasSetting } from '../../../../sdk-core/src/contracts/rectLightAtlasOptions.ts'
import { followAtlasModule } from '../../frame/slots/moduleFollow.ts'
import {
  NO_RECT_ATLAS_SLOT,
  type RectAtlasSlot,
} from '../../../../sdk-core/src/scene/light/fields.ts'
import {
  sourceTextureOffsetOf,
  sourceTextureScaleOf,
} from '../../../../sdk-core/src/scene/light/lightSourceTexture.ts'
import type { SceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createRectLightAtlasManager, type AtlasConfig, type AtlasUpdate } from './manager.ts'
import {
  atlasFormatFor,
  atlasPasses,
  rectAtlasProgramsReady,
  encodeAdd,
  encodeClear,
  encodeCopy,
  encodeFilter,
  makeAtlasTexture,
  noAtlasTexture,
  releaseAtlasPasses,
  type AtlasPasses,
  type AtlasTexture,
} from './gpu.ts'
import { forgetPictures, heldPictures, releasePictures, type Pictures } from './pictures.ts'
import { slotGateRuns } from '../../session/moduleGates.ts'

/** What the frame keeps of the rectangle lights' atlas: the slots, the texture, and the slot each textured light holds. */
export interface RectLightAtlasFrame {
  readonly manager: ReturnType<typeof createRectLightAtlasManager>
  gpu: AtlasTexture
  /** The atlas's view, made with its texture: the one object programs' bind groups are keyed by. */
  view: GPUTextureView | undefined
  /** What a program that reads the pictures binds (`rectAtlasResources`), made with the view. */
  resources: { view: GPUTextureView; sampler: GPUSampler } | undefined
  /** The buffers and groups the atlas's passes draw with, and the pictures they draw, held from
   *  image to image: a live picture refreshed each image makes nothing. */
  readonly passes: AtlasPasses
  readonly pictures: Pictures
  /** The slot each light that names a picture holds, by light id, with what it holds it for. */
  readonly held: Map<string, { image: HostImage; share: string; slot: number }>
  /** The store's atlas epoch and the pictures' version the slots were last synced at. */
  epoch: number
  imagesVersion: number
  /** The atlas's settings, read again into this one object each image (`readAtlasConfig`). */
  readonly config: { -readonly [K in keyof AtlasConfig]: AtlasConfig[K] }
}

type Rt = WebgpuPagesRuntime

/** Whether the rect light pictures module lets the session's rectangles wear their pictures: the world's word, read live
 *  (`EngineContext.rectLightPicturesGate`); absent — a session no world opened —, they do. */
const rectLightPicturesOn = (rt: Pick<Rt, 'context'>) =>
  slotGateRuns(rt.context.rectLightPicturesGate)

/** The rectangle lights that wear a picture as the image draws them: the store's count (`sourceTextured`), none while the rect light
 *  pictures module is off, so a program is asked and bound as for a scene whose rectangles name none. The one reading of the module's
 *  word the frame's step, the resources the programs bind and the lit programs' key share. */
export const picturedRectLights = (rt: Pick<Rt, 'context' | 'lights'>) =>
  rectLightPicturesOn(rt) ? rt.lights.store.sourceTextured : 0

const frameOf = (rt: Rt): RectLightAtlasFrame =>
  (rt.lights.rectAtlas ??= {
    manager: createRectLightAtlasManager(),
    gpu: noAtlasTexture(),
    view: undefined,
    resources: undefined,
    passes: atlasPasses(),
    pictures: heldPictures(),
    held: new Map(),
    epoch: -1,
    imagesVersion: -1,
    config: {
      maxResolution: 0,
      maxRatio: 0,
      forceUpdate: false,
      resetOnChange: false,
      clear: false,
      debugClear: false,
      filterQuality: 0,
      format: 0,
    },
  })

/** The atlas's settings of this image, written over the frame's (`RectLightAtlasFrame.config`). */
function readAtlasConfig(rt: Rt, config: RectLightAtlasFrame['config']): AtlasConfig {
  // No greater than the device's textures.
  config.maxResolution = Math.min(
    readRectLightAtlasSetting(rt, 'rectLightAtlasMaxResolution'),
    rt.gpu.device?.limits.maxTextureDimension2D ?? Infinity,
  )
  config.maxRatio = readRectLightAtlasSetting(rt, 'rectLightAtlasMaxTextureRatio')
  config.forceUpdate = readRectLightAtlasSetting(rt, 'rectLightAtlasForceUpdate')
  config.resetOnChange = readRectLightAtlasSetting(rt, 'rectLightAtlasResetOnChange')
  config.clear = readRectLightAtlasSetting(rt, 'rectLightAtlasClear')
  config.debugClear = readRectLightAtlasSetting(rt, 'rectLightAtlasDebugClear')
  config.filterQuality = readRectLightAtlasSetting(rt, 'rectLightAtlasFilterQuality')
  config.format = readRectLightAtlasSetting(rt, 'rectLightAtlasFormat')
  return config
}

/**
 * Gives each light that names a picture a slot for the picture the host registered under its id, and takes back the slot of a light that went
 * or whose picture or share of it changed. A picture not registered (yet) gives the light no slot: it lights as a plain rectangle.
 */
function syncSlots(
  frame: RectLightAtlasFrame,
  store: SceneLightStore,
  images: { get(id: string): HostImage | undefined } | undefined,
  maxRatio: number,
) {
  const alive = new Set<string>()
  for (let slot = 0; slot < store.count; slot++) {
    const id = store.ids[slot]
    const light = store.light(id)!
    if (light.sourceTexture === undefined) continue
    alive.add(id)
    const image = images?.get(light.sourceTexture)
    const [sx, sy] = sourceTextureScaleOf(light)
    const [ox, oy] = sourceTextureOffsetOf(light)
    const share = `${sx},${sy},${ox},${oy}`
    const had = frame.held.get(id)
    if (had && had.image === image && had.share === share) continue
    if (had) frame.manager.removeTexture(had.slot)
    frame.held.delete(id)
    if (!image) continue
    const slotId = frame.manager.addTexture(image, [sx, sy, ox, oy], maxRatio)
    frame.held.set(id, { image, share, slot: slotId })
  }
  for (const [id, entry] of frame.held)
    if (!alive.has(id)) {
      frame.manager.removeTexture(entry.slot)
      frame.held.delete(id)
    }
}

/** The atlas's texture changed (made or given back): the view programs bind is made again with it. */
function setTexture(frame: RectLightAtlasFrame, device: GPUDevice, next: AtlasTexture) {
  if (frame.gpu.texture && frame.gpu.texture !== next.texture) retire(device, frame.gpu.texture)
  frame.gpu = next
  frame.view = next.texture?.createView()
  frame.resources = frame.view && { view: frame.view, sampler: postSamplers(device).mipped }
}

/** What an update asks of the device, encoded: the atlas made or cleared, the slots moved, the pictures drawn and filtered. */
function encodeUpdate(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  frame: RectLightAtlasFrame,
  update: AtlasUpdate,
  config: AtlasConfig,
) {
  if (update.made) {
    const next = makeAtlasTexture(device, update.made, atlasFormatFor(device, config.format))
    if (config.debugClear) encodeClear(device, encoder, next, true)
    if (update.copies && frame.gpu.texture)
      encodeCopy(device, encoder, frame.gpu, next, update.copySlots, frame.passes)
    setTexture(frame, device, next)
  } else if (update.clear) encodeClear(device, encoder, frame.gpu, config.debugClear)
  if (!update.drawn.length) return
  // Slots that show shares of one picture read it drawn once this update (`pictureGroup`).
  frame.pictures.update++
  const { drawn, sourceMipBias } = update
  encodeAdd(device, encoder, frame.gpu, frame.passes, frame.pictures, drawn, sourceMipBias)
  encodeFilter(device, encoder, frame.gpu, frame.passes, drawn, config)
}

/** The slot of each textured light written into its lanes (`LIGHT_FIELD.rectAtlasOriginX`): where
 *  its picture is in `frame`'s atlas, none while it has no place — every one none with no `frame`
 *  (the module's stop, `stopRectLightPictures`). */
function assignLanes(frame: RectLightAtlasFrame | undefined, store: SceneLightStore) {
  for (let at = 0; at < store.count; at++) {
    const id = store.ids[at]
    if (store.light(id)?.sourceTexture === undefined) continue
    // A light whose picture is not registered holds no slot: its lanes say none.
    const entry = frame?.held.get(id)
    const place = entry ? frame!.manager.placeOf(entry.slot) : undefined
    const slot: RectAtlasSlot = place?.placed
      ? { x: place.x, y: place.y, width: place.width, height: place.height }
      : NO_RECT_ATLAS_SLOT
    store.assignRectAtlasSlot(at, slot)
  }
}

/**
 * The rectangle lights' atlas of an image, before the light buffer goes up: the slots followed with the lights that name a picture and the
 * pictures the host registered (`world.setRectLightTexture`), the atlas packed, made and drawn where something changed, and each light's
 * lanes given the place of its picture. Nothing is made, and no light is looked at, while the scene has no light that names a picture, nor
 * while the rect light pictures module is off (`rectLightPicturesOn`): no program asked, no atlas, every rectangle lit as a plain one.
 */
export function encodeRectLightAtlas(rt: Rt, device: GPUDevice, encoder: GPUCommandEncoder) {
  const { store } = rt.lights
  if (!rectLightPicturesOn(rt) || (store.sourceTextured === 0 && !rt.lights.rectAtlas)) return
  const frame = frameOf(rt)
  const config = readAtlasConfig(rt, frame.config)
  // The pipelines compile off the frame, swapped in: the lights are plain rectangles meanwhile, no frame held.
  if (
    !rectAtlasProgramsReady(
      device,
      rt.run.gate,
      atlasFormatFor(device, config.format),
      config.debugClear,
    )
  )
    return
  const images = rt.context.rectLightImages
  const version = images?.version ?? 0
  const synced = frame.epoch !== store.rectAtlasEpoch || frame.imagesVersion !== version
  if (synced) {
    syncSlots(frame, store, images, config.maxRatio)
    frame.epoch = store.rectAtlasEpoch
    frame.imagesVersion = version
    // The pictures no slot shows any more go: a light that went, or named another.
    const { slots } = frame.manager
    forgetPictures(device, frame.pictures, (image) => slots.some((slot) => slot.source === image))
  }
  if (images) {
    const refreshed = images.takeRefreshed()
    for (let at = 0; at < refreshed.length; at++) frame.manager.refresh(refreshed[at]!)
  }
  const update = frame.manager.update(config)
  if (update) encodeUpdate(device, encoder, frame, update, config)
  // A picture drawn again in place moves no lane.
  if (synced || update?.placed) assignLanes(frame, store)
  // No light names a picture any more: the texture goes, and is made again with the next one.
  if (store.sourceTextured === 0) releaseRectLightAtlas(rt)
}

/** The atlas's resources a program that reads the pictures binds, none while no light has a picture in it (`picturedRectLights`). */
export function rectAtlasResources(rt: Rt) {
  return picturedRectLights(rt) === 0 ? undefined : rt.lights.rectAtlas?.resources
}

/** Hands the atlas, the buffers its passes hold and the pictures they draw to the retire list: the
 *  session's end, or no light names a picture. */
export function releaseRectLightAtlas(rt: Rt) {
  const frame = rt.lights.rectAtlas
  if (!frame) return
  const { device } = rt.gpu
  if (device) {
    if (frame.gpu.texture) retire(device, frame.gpu.texture)
    releaseAtlasPasses(device, frame.passes)
    releasePictures(device, frame.pictures)
  }
  rt.lights.rectAtlas = undefined
}

/** The module stopped: every rectangle that names a picture given its lanes' none (each lit as a plain rectangle), then the atlas
 *  retired — destroyed at once by the follow (`followAtlasModule`) — with the slots and the pictures' record the frame held. Whether
 *  the session held them. */
function stopRectLightPictures(rt: Rt) {
  if (!rt.lights.rectAtlas) return false
  assignLanes(undefined, rt.lights.store)
  releaseRectLightAtlas(rt)
  // The atlas's programs (`gpu.ts`, `pictures.ts`), made once a device, stay: the device's own cache of pipelines holds them anyway.
  return true
}

/**
 * The rect light pictures module turned, or the session opened under its word (`Engine.followModule('rectLightPictures')`): the session follows
 * it (`rectLightPicturesOn`). Off, what it holds of them given back (`stopRectLightPictures`), its views drawn again once where it held
 * some — the image of rectangles that name no picture —; on, its views drawn again once where a rectangle names a picture, the next
 * image making the atlas anew from the pictures the host registered, as a session's first. Whether its image may change: the
 * module's life asks one then.
 */
export const followRectLightPictures = (rt: Rt) =>
  followAtlasModule(
    rt,
    rectLightPicturesOn(rt),
    () => picturedRectLights(rt) > 0,
    () => stopRectLightPictures(rt),
  )
