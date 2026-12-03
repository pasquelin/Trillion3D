// THE FOG'S VOLUME, the fog's code's part of the renderer's encode of the fog
// (`frame/render/encodeFogVolume.ts`, which calls it through `fogVolumePass`, lent as the family
// loads, `./volumeLent.ts`): the volume's GPU work made once a scene turns the volume on — at a
// frame's entry (`askFogVolume`, the code's `ask`) or at the image that builds it —, then the
// volume built over the image's inputs where its passes are compiled and the lights are on the GPU.
// What the renderer keeps of the fog whatever this code does — the cubemap, the view block, what the
// programs read the fog through — stays in its encode.
import type { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  fogVolumeMedium,
  fogVolumeStateOf,
  type FogVolumeState,
} from '../../frame/render/encodeFogVolume.ts'
import { createFogVolumeGpu } from './gpu.ts'
import { clearFogInputs, fogInputsOf } from './fogInputs.ts'

/** The volume's GPU work made where there is none: its pipelines compile off the frame, swapped in,
 *  their landing drawing the view again (`createFogVolumeGpu`). */
function startVolume(rt: WebgpuPagesRuntime, device: GPUDevice, held: FogVolumeState) {
  if (held.gpu) return
  const failed = (error: unknown) => rt.diag.diagnosticFailure('fog-volume-program-failed', error)
  held.gpu = createFogVolumeGpu(
    device,
    failed,
    rt.gpu.deferred!.placeholders.fog,
    rt.run.gate,
    rt.setup.fogSphere,
  )
}

/** Starts the volume's GPU work once a scene turns the volume on, at a frame's entry
 *  (`PassSlotCode.ask`): the session's first image waits for its pipelines; after it they are
 *  swapped in, no frame held, the images built without the volume until they land
 *  (`createFogVolumeGpu`). A scene with none makes nothing, and reads no setting. */
export function askFogVolume(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { gpu } = rt
  if (gpu.deferred && fogVolumeMedium(rt)) startVolume(rt, device, fogVolumeStateOf(gpu))
}

/** The volume of this image whose medium `look` names (with the run's settings and the fog's
 *  cubemap, `fogInputsOf`), built in the run `steps`: its GPU work made where there is none, then,
 *  where its passes are compiled and the lights are on the GPU, the volume built over the image's
 *  inputs — its integrated view, none where the quality is `off` or
 *  the budget refuses its textures —; none otherwise, the volume's textures let go then. `direct`
 *  is what the light lists encoded. */
export function encodeFogVolumePass(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  steps: ComputeRun,
  cam: EngineCamera,
  direct: ArrayLike<number>,
  held: FogVolumeState,
  look: Parameters<typeof fogInputsOf>[5],
): GPUTextureView | undefined {
  startVolume(rt, device, held)
  const buffer = rt.lights.buffer
  if (!buffer || !held.gpu?.ready) {
    held.gpu?.reset()
    return undefined
  }
  const cut = rt.run.gate.temporalRevision !== held.revision
  held.revision = rt.run.gate.temporalRevision
  const inputs = fogInputsOf(rt, cam, direct, device, buffer, look, cut)
  try {
    return held.gpu.encode(steps, inputs)
  } finally {
    clearFogInputs()
  }
}
