// THE TRANSLUCENT LIGHT VOLUME'S READ SIDE: what the renderer reads of the volume a view holds,
// whatever the volume's own passes do (`frame.ts`) — the texture the blends bind (the one-cell
// stand-in where none is made), the view's words on it, whether its history still converges — and
// the volume let go with its view.
import { retireDisposable } from '../../gpu/core/frameRetire.ts'
import { clearVolumeView } from '../../gpu/core/standIns.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { WebgpuGpuState } from '../../frame/backend/state/gpu.ts'
import type { TranslucentLightVolumeGpu } from '../../modules/translucentLightVolume/engine.ts'

/** What a view holds of the translucent light volume: its GPU work, made once the scene's surfaces are lit from it, and the last
 *  camera cut (`TranslucencyInputs.cut`). */
export interface TranslucentLightVolumeState {
  gpu?: TranslucentLightVolumeGpu
  revision?: number
  /** Bytes of the textures the view holds for the volume. */
  readonly bytes: number
}

/** The texture the blends bind as the volume: this image's, the one-cell stand-in where none is made. */
export const translucentLightVolumeView = (
  rt: Pick<WebgpuPagesRuntime, 'gpu'>,
  device: GPUDevice,
) => rt.gpu.translucentLightVolume?.gpu?.published.view ?? clearVolumeView(device)

/** What the blends read of this image's volume beyond the texture — the cascades' boxes and the cells a side —, none where none is
 *  made (`BlendView.volumeRead` then says so). */
const translucentLightVolumePublished = (rt: Pick<WebgpuPagesRuntime, 'gpu'>) => {
  const published = rt.gpu.translucentLightVolume?.gpu?.published
  return published?.view ? published : undefined
}

/** The view's words (`BlendView.volumeCorner`, `volumeScale`, `volumeRead`) for this image: the cascades' boxes and the cells a side,
 *  the noise on the point a surface reads the volume at and the image's number; the cells a side 0 where no volume is made, which
 *  the surfaces read as black. */
export function writeTranslucentLightVolumeView(
  rt: WebgpuPagesRuntime,
  out: Float32Array,
  corner: number,
  scale: number,
  read: number,
) {
  const published = translucentLightVolumePublished(rt)
  if (!published) return void (out[read] = 0)
  out.set(published.corner, corner)
  out.set(published.scale, scale)
  out[read] = published.dim
  out[read + 1] = published.offsetRadius
  out[read + 2] = rt.run.frame
}

/** Whether the volume still advances toward the light its history converges to (`TranslucentLightVolumeGpu.settling`). */
export const translucentLightVolumeSettling = (
  gpu: Pick<WebgpuGpuState, 'translucentLightVolume'>,
) => !!gpu.translucentLightVolume?.gpu?.settling

/** The volume of the view `gpu` let go — its passes, its textures, its history —, the blends then
 *  binding the one-cell stand-in: its GPU work retired whole on `device` with the image that may
 *  still name it, its bytes given back to the budget at once; destroyed at once where there is no
 *  device. Whether it held one. */
export function disposeTranslucentLightVolume(
  gpu: Pick<WebgpuGpuState, 'translucentLightVolume'>,
  device: GPUDevice | undefined,
) {
  const made = gpu.translucentLightVolume?.gpu
  gpu.translucentLightVolume = undefined
  retireDisposable(device, made)
  return !!made
}
