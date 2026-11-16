// THE TRANSLUCENCY LIGHTING VOLUME'S READ SIDE: what the renderer reads of the volume a view holds,
// whatever the volume's own passes do (`frame.ts`) — the texture the blends bind (the one-cell
// stand-in where none is made), the view's words on it, whether its history still converges — and
// the volume let go with its view.
import { clearVolumeView } from '../../gpu/core/standIns.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { WebgpuGpuState } from '../../frame/backend/state/gpu.ts'
import type { TranslucencyVolumeGpu } from '../../modules/translucencyVolume/engine.ts'

/** What a view holds of the translucency lighting volume: its GPU work, made once the scene's surfaces are lit from it, and the last
 *  camera cut (`TranslucencyInputs.cut`). */
export interface TranslucencyVolumeState {
  gpu?: TranslucencyVolumeGpu
  revision?: number
  /** Bytes of the textures the view holds for the volume. */
  readonly bytes: number
}

/** The texture the blends bind as the volume: this image's, the one-cell stand-in where none is made. */
export const translucencyVolumeView = (rt: Pick<WebgpuPagesRuntime, 'gpu'>, device: GPUDevice) =>
  rt.gpu.translucencyVolume?.gpu?.published.view ?? clearVolumeView(device)

/** What the blends read of this image's volume beyond the texture — the cascades' boxes and the cells a side —, none where none is
 *  made (`BlendView.volumeRead` then says so). */
const translucencyVolumePublished = (rt: Pick<WebgpuPagesRuntime, 'gpu'>) => {
  const published = rt.gpu.translucencyVolume?.gpu?.published
  return published?.view ? published : undefined
}

/** The view's words (`BlendView.volumeCorner`, `volumeScale`, `volumeRead`) for this image: the cascades' boxes and the cells a side,
 *  the noise on the point a surface reads the volume at and the image's number; the cells a side 0 where no volume is made, which
 *  the surfaces read as black. */
export function writeTranslucencyVolumeView(
  rt: WebgpuPagesRuntime,
  out: Float32Array,
  corner: number,
  scale: number,
  read: number,
) {
  const published = translucencyVolumePublished(rt)
  if (!published) return void (out[read] = 0)
  out.set(published.corner, corner)
  out.set(published.scale, scale)
  out[read] = published.dim
  out[read + 1] = published.offsetRadius
  out[read + 2] = rt.run.frame
}

/** Whether the volume still advances toward the light its history converges to (`TranslucencyVolumeGpu.settling`). */
export const translucencyVolumeSettling = (gpu: Pick<WebgpuGpuState, 'translucencyVolume'>) =>
  !!gpu.translucencyVolume?.gpu?.settling

/** A volume's GPU work, destroyed by whoever lets it go. */
type HeldVolume = { destroy(): void }

/** What lets a volume go without a retire list: its GPU work destroyed at once. */
const destroyAtOnce = (held: HeldVolume) => held.destroy()

/** The volume of the view `gpu` let go — its passes, its textures, its history —, the blends then
 *  binding the one-cell stand-in: its GPU work given to `destroy`, at once, or retired where an image
 *  still being encoded may name it (the module's stop). Whether it held one. */
export function disposeTranslucencyVolume(
  gpu: Pick<WebgpuGpuState, 'translucencyVolume'>,
  destroy: (held: HeldVolume) => void = destroyAtOnce,
) {
  const made = gpu.translucencyVolume?.gpu
  gpu.translucencyVolume = undefined
  if (!made) return false
  destroy({ destroy: () => made.dispose() })
  return true
}
