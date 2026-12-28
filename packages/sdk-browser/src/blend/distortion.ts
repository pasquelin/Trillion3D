import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { listSwapped } from '../lighting/deferred/fullscreen.ts'
import { programSwapped } from '../lighting/deferred/compileLedger.ts'
import { clearedAttachment, loadedColourTarget } from '../gpu/core/passTargets.ts'
import { drawBlendRuns } from './draw.ts'
import { noModulationView } from './translucencyLayers.ts'
import { DISTORTION_APPLY_PASS, DISTORTION_PASS } from '../diagnostic/time/stage/passLabels.ts'
import { DISTORTION_GROUP, type TransmitPipelines } from './stagePipelines.ts'
import { drawsDistortion } from './distortionDrawn.ts'
import { frameRecord } from '../frame/frameRecord.ts'

/** The image (`run.frame`) each backdrop's offsets were last drawn for (`encodeDistortion`): its
 *  target is cleared only by an image that draws, and keeps an older image's offsets else. */
const drawnFor = new WeakMap<object, number>()

/** The offsets the refracting layers bent the opaque scene by in this image (`encodeDistortion`), which
 *  the temporal pass follows the scene seen through by (`TaaInputs.distortion`); none where this image
 *  drew none — the target then holds another image's. */
export function distortedThisImage(rt: WebgpuPagesRuntime) {
  const backdrop = rt.gpu.backdrop
  return backdrop && drawnFor.get(backdrop) === rt.run.frame ? backdrop.distortionView : undefined
}

const distortionTarget = clearedAttachment()
const distortionDepth = { depthReadOnly: true } as GPURenderPassDepthStencilAttachment
const DISTORTION: GPURenderPassDescriptor = frameRecord({
  label: DISTORTION_PASS,
  colorAttachments: [distortionTarget],
  depthStencilAttachment: distortionDepth,
})
const { target: applyTarget, descriptor: APPLY } = frameRecord(
  loadedColourTarget(DISTORTION_APPLY_PASS),
)

/**
 * The distortion, before the translucency is drawn over it: the offsets of the refracting layers of the image
 * accumulated into their half-float target — added, depth-tested against the opaque scene, no
 * depth written (`fsDistortion`), then the opaque scene copied and drawn again full screen,
 * moved by them, where one was accumulated (`fsDistortionApply`, the fragment's drop sparing the pixels
 * nothing bent). Refraction moves the opaque scene alone: every translucent layer is drawn
 * over it after. None where the image draws no distortion (`drawsDistortion`). Returns the draws
 * encoded.
 */
export function encodeDistortion(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  transmission: TransmitPipelines | undefined,
) {
  if (!drawsDistortion(rt, transmission)) return 0
  const { gpu } = rt,
    backdrop = gpu.backdrop!,
    view = gpu.deferred!.uniform!
  const [width, height] = gpu.targetSize
  distortionTarget.view = backdrop.distortionView
  // The opaque depth, tested and read at once: a read-only attachment.
  distortionDepth.view = gpu.depthView!
  // The accumulation, the scene copy and the application are one chain: none runs while a program
  // of it compiles, swapped in, no frame held (`listSwapped`).
  if (!listSwapped(device, transmission.distortionChain(), rt.run.gate)) return 0
  // The water shaded under these layers says where it read its bed (`TaaInputs.place`): taken once the application that does is compiled.
  const water = gpu.temporal?.inputs,
    told = water?.placeVaries && water.place,
    placed = told && programSwapped(device, transmission.applyPlaced(), rt.run.gate)
  const applying = (placed ? transmission.applyPlaced() : transmission.apply).get()!
  const pass = encoder.beginRenderPass(DISTORTION)
  pass.setViewport(0, 0, width, height, 0, 1)
  pass.setBindGroup(DISTORTION_GROUP, transmission.distortionGroup(view, gpu.depthView!))
  const encoded = drawBlendRuns(rt, device, pass, transmission.distortion, { reflected: false })
  pass.end()
  encoder.copyTextureToTexture({ texture: gpu.hdrTexture! }, { texture: backdrop.color }, [
    width,
    height,
  ])
  applyTarget.view = gpu.hdrView!
  const apply = encoder.beginRenderPass(APPLY)
  apply.setViewport(0, 0, width, height, 0, 1)
  apply.setPipeline(applying)
  apply.setBindGroup(0, transmission.applyEmpty)
  apply.setBindGroup(
    DISTORTION_GROUP,
    transmission.applyGroup(
      view,
      backdrop.distortionView,
      backdrop.colorView,
      told || noModulationView(device),
    ),
  )
  apply.draw(3)
  apply.end()
  drawnFor.set(backdrop, rt.run.frame)
  return encoded + 1
}
