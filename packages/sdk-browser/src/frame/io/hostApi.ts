import { nothing } from '../../../../sdk-core/src/runtime/nothing.ts'
import { environmentExposure } from '../../../../sdk-core/src/scene/core/environment.ts'
import type { VisPage } from '../../visibility/types.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { readbackImage } from '../render/flush.ts'
import { frameTargetsAwaited } from '../prepare/targetGrant.ts'
import { displayOwed, restDisplay } from '../prepare/displayMoving.ts'
import { asideTargets } from '../prepare/targetsAside.ts'
import { deviceAnswer } from '../loop/deviceAnswer.ts'
import { releaseHeld } from '../loop/slot.ts'
import { waitOutCaptures } from './captureSlot.ts'
import { defaultEngineCamera } from '../../camera/engineCamera.ts'
import type { ViewCamera } from '../../camera/world.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { breakHeldFrame } from '../backend/state/view.ts'
import { shownDisplay } from './displayRead.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { picturedRectLights } from '../../modules/rectLightPictures/engine.ts'

/**
 * The contract's light store has changed. Nothing is recomputed here: the next image rereads the
 * store, pushes the buffer again if its revision moved, and the shadow scheduler takes over. The
 * cached capture is invalidated so the host does not reread the image from before the light.
 */
export function refreshSceneLights(rt: WebgpuPagesRuntime) {
  const { lights } = rt
  rt.capture.capturedRevision = -1
  // Origin of the scene change: a declared light was added, set or removed.
  rt.run.gate.movedInPlace(CAUSE.sceneLights)
  rt.diag.engineDiagnostic('direct-lighting-changed', 'Contract lights updated', {
    version: 1,
    lights: lights.store.count,
    view: lights.store.lightingView,
    unlit: lights.store.unlit,
    exposure: environmentExposure(lights.store.environment),
  })
}

/**
 * The simple lights of the images to come have changed (`SceneLightStore.setSimpleLights`), perhaps at every image: the image held is
 * drawn again and the cached capture dropped, and nothing else is: those lights feed no shadow map, no bounce and no cache of the
 * scene's lights, and the next image pushes their slots alone.
 */
export function refreshSimpleLights(rt: WebgpuPagesRuntime) {
  rt.capture.capturedRevision = -1
  // Every view that shows the lights draws them again: the drawn one, the main one and those drawn beside it.
  const { main, active, persistent } = rt.views
  breakHeldFrame(rt, main, CAUSE.simpleLights)
  if (active !== main) breakHeldFrame(rt, active, CAUSE.simpleLights)
  for (const view of persistent) if (view !== active) breakHeldFrame(rt, view, CAUSE.simpleLights)
}

/**
 * A picture the rect lights hold was registered, replaced, forgotten or written in place — a video's
 * frame, each image —: the next image draws it into the atlas (`encodeRectLightAtlas`), so the image
 * held is drawn again and the cached capture dropped, as a light written moves them
 * (`refreshSceneLights`); the light store is not read again, no record has changed. Nothing moves
 * while no rectangle wears a picture (`picturedRectLights`: none names one, or the rect light
 * pictures module is off): the image cannot change, and the module's start draws the views again.
 */
export function refreshLightPictures(rt: WebgpuPagesRuntime) {
  if (picturedRectLights(rt) === 0) return
  rt.capture.capturedRevision = -1
  rt.run.gate.movedInPlace(CAUSE.lightPictures)
}

/**
 * The store of the objects voxelised into the fog's volume, or the one of the fog spheres, has
 * changed. As for the lights, nothing is recomputed here: the next image reads the store, and the
 * cached capture is invalidated.
 */
export function refreshFogVolumes(rt: WebgpuPagesRuntime) {
  rt.capture.capturedRevision = -1
  rt.run.gate.movedInPlace(CAUSE.fogVolumes)
}

/** Re-renders the last camera once new pages arrived, unless a readback is holding the image. */
export function syncResident(rt: WebgpuPagesRuntime) {
  const { run, gpu, capture } = rt
  if (capture.capturing) return
  if (run.lost || !gpu.device || !gpu.cache || !run.lastCamera) return
  // Page bytes are already accepted. Keep the submitted image stable until its
  // explicit readback completes; the next render selects/uploads those bytes.
  if (capture.capturePending) {
    capture.captureStreamingDeferrals++
    return
  }
  // A complete cut is reselected for the latest camera; CPU arrival alone
  // never authorizes replacing any region's GPU fallback.
  // Origin of the resource change: residency just moved under the held image.
  run.gate.resourcesChanged(CAUSE.residentSynced)
  renderWebgpuPages(rt, run.lastCamera)
}

/** Whether the pixels read back at the image in place are held (`readbackImage`). */
const imageHeld = ({ capture, run }: WebgpuPagesRuntime) =>
  !!capture.capturedPixels && capture.capturedRevision === run.imageRevision

/** Whether the image to read is still to be drawn: the display is of no shape its size asks
 *  (`displayOwed`); or, its pixels not held (`imageHeld`), no display holds an image of its size —
 *  targets made at another size, or before any image, that no image was submitted into
 *  (`shownDisplay`). A frame dropped leaves the display holding the image before it: none owed. */
const imageOwed = (rt: WebgpuPagesRuntime) =>
  displayOwed(rt) || (!imageHeld(rt) && !shownDisplay(rt))

/**
 * The image to read drawn first where it is owed (`imageOwed`): the exact size for targets kept
 * while the display moves (`displayMoving.ts`), or an image of the display's size for targets that
 * hold none, drawn as a frame is, with the views beside it (`draw`). What the device still answers
 * for the frame comes first, targets made aside too, which would hold back the size asked, and a
 * capture drawing aside, whose frame owed is this draw (`waitOutCaptures`). Nothing awaited after
 * this draw lets another frame in. None to read while no frame drew yet, the frame drawn composed
 * none, or another capture still holds the engine with nothing under way to wait out: refused, the
 * kept image neither drawn over nor its display moved.
 */
async function drawExactImage(rt: WebgpuPagesRuntime, draw: (camera: ViewCamera) => void) {
  const { run, capture } = rt
  await deviceAnswer(rt)
  await asideTargets(rt)?.done
  // The caller draws the frame itself: the wait draws nothing after each capture.
  await waitOutCaptures(capture, nothing)
  if (!imageOwed(rt)) return
  if (run.lastCamera && !capture.capturing) {
    restDisplay(rt)
    draw(run.lastCamera)
    if (!imageOwed(rt)) return
  }
  throw new Error('CAPTURE_NOT_READY: render before capture')
}

/**
 * The current image, bottom row first: the one the last flush read back when it is still current —
 * answered before the display is looked at, a display of the shape asked aside —, else the display
 * copied into a mapped buffer (`readbackImage`, one read at a time) — awaited, never the canvas,
 * never a present, and no frame waits for it: the copy is queued behind the image's own work and
 * any later frame behind the copy. A frame dropped leaves the display holding the image before it,
 * which is read. Targets no image was submitted into yet are never read: at the display's size, the
 * display before them, which the canvas keeps showing, is read in their place; at another size, or
 * before any image, the image is drawn first (`drawExactImage`), `CAPTURE_NOT_READY` where that
 * frame composes none, as while targets are asked the held way. `draw` draws a frame as the backend
 * does.
 */
export async function captureImage(rt: WebgpuPagesRuntime, draw: (camera: ViewCamera) => void) {
  const { run, gpu, capture } = rt,
    gpuDevice = gpu.device
  if (run.lost) throw new Error('WEBGPU_LOST')
  // A frame holding its submit for its slot is the image drawn last: sent before anything is read,
  // its revision counted (`../loop/slot.ts` `releaseHeld`).
  releaseHeld(rt)
  // A flush reading this image back already: its read serves the capture too.
  if (capture.capturePending) await capture.capturePending.catch(() => undefined)
  if (imageOwed(rt)) await drawExactImage(rt, draw)
  // A capture drawing aside is waited out, the frame owed drawn: the image read is the view's now,
  // never refused for it, never the one of before it.
  await waitOutCaptures(capture, () => run.lastCamera && !run.lost && draw(run.lastCamera))
  if (imageHeld(rt)) return capture.capturedPixels!
  // No frame drawn yet, or targets not granted: no image is held.
  const busy = capture.capturing || frameTargetsAwaited(rt)
  if (!gpuDevice || !gpu.displayTexture || !run.lastCamera || busy)
    throw new Error('CAPTURE_NOT_READY: render before capture')
  // A frame submitted meanwhile is queued after the copy: the pixels are this revision's still.
  const read = readbackImage(rt, gpuDevice)
  if (!read) throw new Error('CAPTURE_NOT_READY: render before capture')
  const pixels = await read
  if (run.lost) throw new Error('WEBGPU_LOST')
  return pixels
}

/** The drawn opaque pages with their bytes, as the CPU raster oracle reads them, and the packed
 *  rank of each — one record serves many placements. */
function drawnOpaquePages(rt: WebgpuPagesRuntime) {
  const pages: VisPage[] = [],
    packed: number[] = []
  const { shown } = rt.run,
    shownPacked = rt.run.shownPacked.ids
  for (let i = 0; i < shown.length; i++) {
    const rec = shown[i]
    if (rec.array && !rec.transparent) {
      pages.push({ ...rec, array: rec.array })
      packed.push(shownPacked[i])
    }
  }
  return { pages, packed }
}

/** The engine camera the last image was drawn from, `null` while no image has been rendered. */
export const drawnCamera = (rt: WebgpuPagesRuntime) => (rt.run.lastCamera ? rt.run.gate.cam : null)

/** Camera the oracles read: the last image's, or a fresh host camera's while no image has been
 *  rendered. */
const engineCameraOf = (rt: WebgpuPagesRuntime) => drawnCamera(rt) ?? defaultEngineCamera()

/** What the CPU raster oracles read of the last image: its drawn pages, their locations, camera,
 *  size, pixel ratio and clear colour. The oracles themselves live in `bench/oracles`. */
export const rasterView = (rt: WebgpuPagesRuntime) => {
  const { pages, packed } = drawnOpaquePages(rt)
  return {
    pages,
    locations: {
      roots: rt.layout.selectionRoots,
      packed,
      placement: rt.layout.placement,
    },
    cam: engineCameraOf(rt),
    size: rt.setup.viewport ?? rt.gpu.targetSize,
    pixelRatio: rt.setup.pixelRatio(),
    clearColor: rt.run.clearColor,
  }
}
