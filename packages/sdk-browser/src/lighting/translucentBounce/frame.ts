// The translucent light volume's read side: what the blends, the fog and the frame's convergence read of
// the volume whatever the bounce does — the texture they bind (this image's, else the one-cell
// stand-in), its sampler, the view's words, whether its history still converges, and its release.
// The volume is made by the bounce's code (`modules/bounce/translucentBounce/frame.ts`), only where the
// bounce lights the image (`wanted`, `settings.ts`): while the code is absent none is made, and the
// surfaces read the stand-in, as where the volume is off.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { WebgpuGpuState } from '../../frame/backend/state/gpu.ts'
import { clearVolumeView } from '../../gpu/core/standIns.ts'
import { retireDisposable } from '../../gpu/core/frameRetire.ts'
import { giSampler } from './resources.ts'

/** The texture the blends bind as the volume, the ambient and the directional light stacked: this image's, the one-cell stand-in (black, half floats, whichever format the volume would hold its light in) where none is made. */
export const translucentBounceView = (rt: WebgpuPagesRuntime, device: GPUDevice): GPUTextureView =>
  rt.gpu.translucentBounce?.published.volume ?? clearVolumeView(device)

/** The sampler the blends read the volume through. */
export const translucentBounceSampler = giSampler

/** The view's words (`BlendView.giGrid`, `giZ`) for this image: the grid's cells and whether a volume is made, and the slices' law; the last
 *  word of the first 0 where none is made, which the surfaces read as the sky light's irradiance alone. */
export function writeTranslucentBounceView(
  rt: Pick<WebgpuPagesRuntime, 'gpu'>,
  out: Float32Array,
  grid: number,
  z: number,
) {
  const published = rt.gpu.translucentBounce?.published
  if (!published?.volume) return void (out[grid + 3] = 0)
  out.set(published.grid, grid)
  out.set(published.z, z)
}

/** Whether the volume still advances toward the light its history converges to: a still view is drawn again till it is whole. */
export const translucentBounceSettling = (gpu: Pick<WebgpuGpuState, 'translucentBounce'>) => {
  const held = gpu.translucentBounce
  return !!held?.published.volume && held.frames < held.horizon
}

/** The volume released: its textures, retired whole on `device` with the image that may still name
 *  them, their bytes given back to the budget at once — the bounce's stop, a view let go
 *  (`disposeViewPasses`) —, destroyed at once where there is no device (`retireDisposable`). */
export function disposeTranslucentBounce(
  gpu: Pick<WebgpuGpuState, 'translucentBounce'>,
  device: GPUDevice | undefined,
) {
  const resources = gpu.translucentBounce?.resources
  gpu.translucentBounce = undefined
  retireDisposable(device, resources)
}
