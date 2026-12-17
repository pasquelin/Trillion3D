import type { EngineCamera } from '../../camera/engineCamera.ts'
import { encodeMaterialPasses } from '../../materials/classes/materialPasses.ts'
import { beginTransparentOcclusion } from '../../blend/transparent/occlusionHost.ts'
import { encodeWebgpuVisibilityPasses } from '../../visibility/passes/passes.ts'
import { slotsSealPyramid } from '../slots/run.ts'
import { skyLightSubmitted } from './encodeSkyLight.ts'
import { abandonFrameEncoder, imagePart, submitColorCopy, withRenderEncoder } from './encoder.ts'
import { afterImage, sendImage } from '../loop/slot.ts'
import { objectShadowTableAwaited } from '../../blend/objectShadow/objectShadowSelf.ts'
import { encodeSurfaceLighting } from './surfaceLighting.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import { followTargets } from '../prepare/followTargets.ts'
import {
  encodeEmptySurfaces,
  ensureGpuRaster,
  ensureVisBindings,
  visibilityRasterStages,
} from './encodeVisSetup.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { encodeHzbOcclusion } from '../../visibility/hzbOcclusion/hzbOcclusion.ts'

/** The visibility-buffer image: the decode and the bins of the clusters the cut listed, main and
 *  post raster passes, material surfaces, lighting and presentation, all in the image's command
 *  buffer — an image that fills in the parts it is cut into at its fills (`imageCut.ts`). */
export function encodeVis(rt: WebgpuPagesRuntime, device: GPUDevice, cam: EngineCamera) {
  const { gpu, vis, run, layout } = rt
  if (!visReady(rt)) return
  const depthTarget = gpu.depthView!
  const [width, height] = gpu.targetSize
  // A face of the sky meshes' capture draws its sky surfaces alone, by the blend pass (`ViewOverrides.skyMeshCapture`).
  // Only the sky's code makes such a face, so its code is there.
  if (rt.views.active.overrides.skyMeshCapture) return skyCode()?.encodeSkyMeshFace(rt, device, cam)
  // The view of the marked depth draws the visibility of the objects that ask for it alone (`ViewOverrides.markedDepthCapture`).
  if (rt.views.active.overrides.markedDepthCapture) return encodeMarkedDepthView(rt, device, cam)
  followTargets(rt) // The lobes, the closure slices and the translucency targets follow what they name.
  // A scene with no opaque page draws the surfaces' clear alone.
  if (!run.gpuSelection || layout.packedPages.length === layout.blendedPageCount)
    return encodeEmptySurfaces(rt, device, cam, depthTarget)
  ensureGpuRaster(rt, device)
  // The identifiers name the clusters of the cut's list: the decoded table holds a record for each.
  const tableRows = vis.gpuBins!.cap
  ensureVisBindings(rt, device, cam, tableRows)
  withRenderEncoder(rt, device, (encoder) =>
    encodeVisImage(rt, device, cam, encoder, width!, height!),
  )
  // A captured scene that is due is drawn between this image and the next, once this one is sent.
  afterImage(rt, skyLightSubmitted)
}

/** Whether what the visibility-buffer image binds is made: its layout, the cache, the positions,
 *  the depth, the visibility target and pipeline, the shading classes and the page table. */
function visReady(rt: WebgpuPagesRuntime) {
  const { gpu, vis } = rt
  return !!(
    vis.visBindGroupLayout &&
    gpu.cache &&
    vis.concatPos &&
    gpu.depthView &&
    vis.visView &&
    vis.visPipelineBack &&
    vis.shadeClasses &&
    vis.pageTable
  )
}

/** The visibility-buffer image's commands on `encoder`, `width` × `height`: the raster, the
 *  surfaces, their lighting, and the image sent — or the encoder abandoned where the translucent
 *  object shadows' table it needs is awaited. */
function encodeVisImage(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  cam: EngineCamera,
  encoder: GPUCommandEncoder,
  width: number,
  height: number,
) {
  const { gpu, vis, run } = rt
  // The frame the transparent clusters are tested under, written before the image's commands.
  beginTransparentOcclusion(rt, cam)
  // This image's pyramid is the one the next image's cut occlusion reads (`noOccluderHistory`).
  run.noOccluderHistory = false
  run.gpuComputeDispatches = 0
  // The main pass's decode and binning run first: the clusters the cut listed before its post pass.
  // The post pass's are decoded and binned by the raster's `rest` (`encodeVisSetup.ts`).
  const raster = visibilityRasterStages(rt, device, encoder)
  if (!raster) throw new Error('VISIBILITY_RASTER_UNAVAILABLE')
  // The trace layers left to a seal of the depth after the surfaces are written, where one comes.
  encodeWebgpuVisibilityPasses(rt, encoder, raster, slotsSealPyramid(rt))
  if (!gpu.surfaces || !gpu.deferred || !gpu.hdrView) throw new Error('DEFERRED_UNAVAILABLE')
  // Surfaces, one class at a time, and the virtual-texture feedback target where each opaque
  // pixel posts the tile rank it wants — completed by transparents, reduced to counts at submit.
  encodeMaterialPasses(rt, encoder)
  // The roots tested against the depth just built, their verdicts read a few images later (`hzbOcclusion`).
  encodeHzbOcclusion(rt, cam, encoder)
  // The voxel trace's counters of a sampled image, copied, then mapped once the image is
  // submitted: no image waits for that readback.
  vis.voxelSteps?.encodeCopy(encoder, run.frame)
  const presented = encodeSurfaceLighting(rt, device, encoder, cam)
  // The translucent object shadows' packed table the records need is asked at the publication, once the shadow maps know their rows: the image that found it too small drew its
  // layers with stand-ins, so it is dropped unsubmitted (the previous image stays shown, the shadow maps' cache forgets the frame it planned: `finishPagedShadowFrame`) and the
  // next frames are held on the device's answer (`deviceAnswer`).
  if (objectShadowTableAwaited(rt)) return abandonFrameEncoder(rt)
  // An image cut at its fills is submitted from its last part, the parts it was cut into ahead of it (`imageCut.ts`);
  // held behind the last image's present where its frame was drawn before that slot (`../loop/slot.ts`).
  sendImage(rt, device, imagePart(rt, encoder), height, width, presented)
}

/**
 * The image of the marked depth view (`ViewOverrides.markedDepthCapture`): the visibility of the objects its cut kept, rastered as the main view's
 * is, then emitted into the marked depth targets in the place of the surfaces' shading. A scene with no opaque page draws nothing: the targets are
 * cleared.
 */
function encodeMarkedDepthView(rt: WebgpuPagesRuntime, device: GPUDevice, cam: EngineCamera) {
  const { gpu, vis, run, layout } = rt
  const capture = rt.views.active.overrides.markedDepthCapture!
  const [width, height] = gpu.targetSize
  // A scene with an opaque page draws its visibility: what the image needs, `encodeVis` checked
  // before the call.
  const drawable = !!run.gpuSelection && layout.packedPages.length !== layout.blendedPageCount
  if (drawable) {
    followTargets(rt)
    ensureGpuRaster(rt, device)
    ensureVisBindings(rt, device, cam, vis.gpuBins!.cap)
  }
  withRenderEncoder(rt, device, (encoder) => {
    if (drawable) {
      run.noOccluderHistory = false
      run.gpuComputeDispatches = 0
      const raster = visibilityRasterStages(rt, device, encoder)
      if (!raster) throw new Error('VISIBILITY_RASTER_UNAVAILABLE')
      encodeWebgpuVisibilityPasses(rt, encoder, raster)
    }
    capture.emit(encoder, drawable)
    submitColorCopy(rt, device, encoder, height, width)
  })
}
