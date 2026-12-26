import type { AirShadowMaps } from '../../lighting/atmosphere/bindings.ts'
import { FLAGS_VIEW } from '../../materials/surface/surfaceOutputs.ts'
import { createAtmosphereGpu, type AtmosphereGpu } from '../../lighting/atmosphere/gpu.ts'
import type { AirInputs } from '../../lighting/atmosphere/encode.ts'
import { FRAME_FLOATS, writeAirFrame } from '../../lighting/atmosphere/frame.ts'
import { FRAME_LAYOUT } from '../../lighting/atmosphere/frameLayout.ts'
import type { AirShape } from '../../lighting/atmosphere/shape.ts'
import {
  pagedShadowConsumerResources,
  pagedShadowOrStandIns,
} from '../../lighting/shadows/pagedShadow/frame/pagedShadowConsumers.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { airStateOf, takeNextAirShape } from './airState.ts'
import { cloudShadowOf } from './encodeCloudShadow.ts'
import { litImageShown } from '../prepare/lit.ts'
import { holdoutOn } from '../prepare/alphaHoldout.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { noiseFrame } from './noiseFrame.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { frameRecord } from '../frameRecord.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { waterViewOf } from '../../modules/water/waterView.ts'

/** What the image tells the air's passes, its frame included, rewritten each image: nothing is
 *  allocated. */
const inputs: AirInputs = frameRecord({
  buffer: undefined as unknown as GPUBuffer,
  version: 0,
  frame: new Float32Array(FRAME_FLOATS),
  maps: undefined as unknown as AirShadowMaps,
  separate: false,
  capture360: false,
})

/** The atmosphere this image shows: the scene's, in a lit view of the lit image, the quality settings
 *  not turning it off (`atmosphereOn`) — the unlit view and the views that paint raw values show
 *  none. The lights' store is told whether the air shades them. */
function atmosphereShown(rt: WebgpuPagesRuntime) {
  const { store } = rt.lights
  const air = store.environment?.atmosphere
  if (!air) return undefined
  const on = airStateOf(rt).quality.atmosphereOn
  // While its programs compile the image shows no air: its lights are not seen through it either.
  store.setAirOn(on && !!rt.gpu.atmosphere?.ready)
  return on && litImageShown(rt) ? air : undefined
}

/** The key of the shape each atmosphere's work was made over (`airShapeKey`), kept as it is made:
 *  the work in place and the one aside are compared to the wanted shape at each ask, twice a frame,
 *  without writing a shape's key again. */
const workKeys = new WeakMap<AtmosphereGpu, string>()

/** The atmosphere's GPU work over `shape`, keyed `key` (`createAtmosphereGpu`), a failure of its programs said. */
function atmosphereOver(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  { shape, key }: { shape: AirShape; key: string },
) {
  const work = createAtmosphereGpu(device, shape, (error) =>
    rt.diag.diagnosticFailure('atmosphere-program-failed', error),
  )
  workKeys.set(work, key)
  return work
}

/** The atmosphere's work over a shape the settings made since (`AirState.next`), made aside, let go. */
function dropAside(gpu: WebgpuPagesRuntime['gpu']) {
  gpu.atmosphereAside?.dispose()
  gpu.atmosphereAside = undefined
}

/** The atmosphere's work let go, the one made aside with it: a session's image passes released
 *  (`../io/metrics.ts`). */
export function dropAtmosphere(gpu: WebgpuPagesRuntime['gpu']) {
  dropAside(gpu)
  gpu.atmosphere?.dispose()
  gpu.atmosphere = undefined
}

/**
 * The view's atmosphere's GPU work, once a scene shows one, its programs swapped in
 * (`AtmosphereGpu.swapped`): the session's first image waits for them; after it no frame is held —
 * an atmosphere added draws no air until its programs landed, as a sky not shown is hidden until
 * it is whole. Work over another shape than the one wanted — the settings made one anew
 * (`AirState.next`), or another view took it first — is replaced by work made aside, the work in
 * place drawing the air as it was meanwhile, at the frame entry that finds its programs landed; the
 * shape is taken then. A view that shows no air lets go of the work aside alone: the new shape waits
 * for a view that shows it, the work in place drawing the air there until the work over it landed.
 * The variants the clouds ask and the sky's draw that holds its light out are swapped in likewise
 * (`airSwapped`): work made aside replaces the work in place once they landed too, no image losing
 * the haze apart, the capture's volume or the sky held out the work in place gave it. A scene with
 * none makes nothing.
 */
export function askAtmosphere(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const state = airStateOf(rt),
    { gpu } = rt
  if (!atmosphereShown(rt)) {
    // The work in place kept, the new shape left waiting: back in a lit view, it is made aside while
    // the work in place draws the air.
    if (state.next) dropAside(gpu)
    return
  }
  const { gate } = rt.run,
    wanted = state.next ?? state
  if (gpu.atmosphere && workKeys.get(gpu.atmosphere) !== wanted.key) {
    if (!gpu.atmosphereAside || workKeys.get(gpu.atmosphereAside) !== wanted.key) {
      dropAside(gpu)
      gpu.atmosphereAside = atmosphereOver(rt, device, wanted)
    }
    if (airSwapped(rt, state.requests, gpu.atmosphereAside, gate)) {
      // Retired with the image that may still bind it: this image's clouds read its frame before
      // the air is encoded (`encodeAir`).
      const replaced = gpu.atmosphere
      retire(device, { destroy: () => replaced.dispose() })
      gpu.atmosphere = gpu.atmosphereAside
      gpu.atmosphereAside = undefined
      takeNextAirShape(state)
    }
  } else {
    dropAside(gpu)
    gpu.atmosphere ??= atmosphereOver(rt, device, wanted)
    takeNextAirShape(state)
  }
  airSwapped(rt, state.requests, gpu.atmosphere, gate)
}

/** Whether every program of `air` this image draws with is compiled, each not swapped in: its own
 *  (`AtmosphereGpu.swapped`), the variants the clouds ask (`variantSwapped`) and the sky's draw that
 *  holds its light out where the image holds it out (`holdoutSwapped`) — those of work made aside
 *  all landed before it replaces the work in place, whose image had them. */
function airSwapped(
  rt: WebgpuPagesRuntime,
  requests: ReturnType<typeof airStateOf>['requests'],
  air: AtmosphereGpu,
  gate: LandingGate,
) {
  let landed = air.swapped(gate)
  if (requests.separate) landed = air.variantSwapped(gate, 'hazeSeparate') && landed
  if (requests.capture360) landed = air.variantSwapped(gate, 'capture360') && landed
  if (atmosphereHoldout(rt)) landed = air.holdoutSwapped(gate) && landed
  return landed
}

/** The paged shadow maps and the blue noise the sky and the haze are drawn with: the engine's where it
 *  projects some, their stand-ins else (`pagedShadowOrStandIns`). */
function mapsOf(rt: WebgpuPagesRuntime) {
  const { placeholders } = rt.gpu.deferred!
  return pagedShadowOrStandIns(pagedShadowConsumerResources(rt), placeholders)
}

/** Whether every map of this image kept the id it had in the image before (`PagedShadowMapIds`: each claimed map left its next-map data under its previous
 *  id, naming the id it has now), so that the previous frame set's tables, indexed by id, describe the same lights. A new map, or one that moved,
 *  makes the previous pages those of another light. */
function mapIdsKept({ state: { ids } }: NonNullable<WebgpuPagesRuntime['lights']['pagedShadow']>) {
  if (ids.nextMapIdCount !== ids.claimedCount) return false
  for (let j = 0; j < ids.nextMapIdCount; j++) {
    const prevId = ids.nextMapIds[j]
    if (ids.nextMaps[prevId].nextMapId !== prevId) return false
  }
  return true
}

/**
 * The paged shadow maps the air's tables are made with, before this image's shadow pages are rendered
 * (`encodePagedShadowFrame`): the pages of the image before. Their page table, projection records and uniforms are the previous
 * frame set's (`PagedShadowResources.prev`, swapped in at the end of that image), of which the pool still holds
 * the pages; the stand-ins where the image before projected none, this one projects none, or a map changed id since (`mapIdsKept`). Chosen once
 * an image.
 */
export function previousMapsOf(rt: WebgpuPagesRuntime) {
  const state = airStateOf(rt)
  if (state.mapsFrame === rt.run.frame && state.maps) return state.maps
  const now = pagedShadowConsumerResources(rt)
  const pagedShadow = rt.lights.pagedShadow
  const held = !!now && !!pagedShadow && state.shadowed === true && mapIdsKept(pagedShadow)
  state.shadowed = !!now
  state.mapsFrame = rt.run.frame
  // Copied: `pagedShadowOrStandIns` rewrites one object at each call, which the sky and the haze ask again later in the image.
  return Object.assign(
    (state.maps ??= {} as NonNullable<typeof state.maps>),
    pagedShadowOrStandIns(
      held && now && pagedShadow
        ? {
            ...now,
            pageTable: pagedShadow.res.prev.pageTable,
            projectionData: pagedShadow.res.prev.projectionData,
            uniforms: pagedShadow.res.prev.uniforms,
          }
        : undefined,
      rt.gpu.deferred!.placeholders,
    ),
  )
}

/**
 * The air's tables and volume for this image, before the lighting resolve reads them: the tables of the air when it changed, the sky around
 * the eye and the haze volume, and the sky's sums when the sun moved. False when the image shows no atmosphere, or its programs are not compiled yet —
 * then the image draws without one, and `encodeSky` draws nothing. A variant the clouds ask is built once compiled, the air built as the image before
 * built it meanwhile (`AtmosphereGpu.variantSwapped`).
 */
export function encodeAtmosphere(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  viewProj: ArrayLike<number>,
  inverseViewProj: ArrayLike<number>,
) {
  const air = atmosphereShown(rt),
    { lights, gpu } = rt
  if (!air || !lights.buffer) return false
  askAtmosphere(rt, device)
  const { requests } = airStateOf(rt)
  if (!gpu.atmosphere?.ready) return false
  const [width, height] = gpu.targetSize
  const capture = requests.capturePosition && { position: requests.capturePosition }
  writeAirFrame(inputs.frame, cam, air, viewProj, inverseViewProj, width, height, {
    capture,
    frameIndex: noiseFrame(rt),
    preExposure: preExposureOf(rt).now,
  })
  inputs.frame[FRAME_LAYOUT.at.hidden] = air.inMainView ? 0 : 1
  inputs.frame[FRAME_LAYOUT.at.hidden + 1] = atmosphereHoldout(rt) ? 1 : 0
  inputs.frame[FRAME_LAYOUT.at.hidden + 2] = waterViewOf(rt).stage === 'after' ? 1 : 0
  const maps = previousMapsOf(rt)
  inputs.buffer = lights.buffer
  inputs.version = lights.store.atmosphereVersion
  inputs.maps = maps
  inputs.cloudShadow = cloudShadowOf(rt)
  inputs.separate = requests.separate && gpu.atmosphere.variant('hazeSeparate').ready
  inputs.capture360 = requests.capture360 && gpu.atmosphere.variant('capture360').ready
  gpu.atmosphere.encode(encoder, inputs)
  return true
}

/** Whether the atmosphere holds its light out of the image's alpha this image (`SceneAtmosphere.holdout`, with the
 *  alpha holdout in effect). */
export const atmosphereHoldout = (rt: WebgpuPagesRuntime) =>
  !!atmosphereShown(rt)?.holdout && holdoutOn(rt)

/** The sky over the lit image where no surface was drawn: after the lighting, before the fog and the
 *  transparents. Where the atmosphere is not drawn in the view (`inMainView`) the sky is black, the fog
 *  pass's colour alone over it. */
export function encodeSky(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  const { gpu } = rt,
    flags = gpu.surfaces?.views()[FLAGS_VIEW]
  if (!gpu.atmosphere || !gpu.hdrView || !flags || !gpu.deferred) return
  const [width, height] = gpu.targetSize
  // Held out, or drawn in no view (`inMainView` off): the sky is black and lays its coverage on the alpha, which
  // leaves the background's where the view draws none.
  const air = atmosphereShown(rt)
  const held = !!air && (atmosphereHoldout(rt) || !air.inMainView)
  gpu.atmosphere.drawSky(encoder, gpu.hdrView, flags, width, height, mapsOf(rt).noise, held)
}

/** The haze marched on the opaque surfaces, over the lit image after the sky (`aerialFastOnOpaque`
 *  off; nothing otherwise, nor where the atmosphere is not drawn in the view): each pixel a surface
 *  drew is hazed up to its depth, and each the thin water was shaded on ahead of it. */
export function encodeOpaqueHaze(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  const { gpu } = rt,
    flags = gpu.surfaces?.views()[FLAGS_VIEW]
  if (
    !rt.lights.store.environment?.atmosphere?.inMainView ||
    !gpu.atmosphere?.drawOpaqueHaze ||
    !gpu.hdrView ||
    !flags ||
    !gpu.depthView ||
    !gpu.deferred
  )
    return
  const [width, height] = gpu.targetSize
  gpu.atmosphere.drawOpaqueHaze(
    encoder,
    gpu.hdrView,
    flags,
    gpu.depthView,
    width,
    height,
    mapsOf(rt).noise,
  )
}
