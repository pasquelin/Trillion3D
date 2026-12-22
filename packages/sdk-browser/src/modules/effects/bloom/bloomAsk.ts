import type { Bloom } from '../../../../../sdk-core/src/world/effect/bloom.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { askDirtMask, dirtShows } from './dirtMask.ts'
import { askConvolutionPrograms } from './convolution/convolutionPrograms.ts'

/**
 * Asks the programs a bloom that draws needs beyond the Gaussian glow's — the convolution's — of
 * `device` off the frame (`../../../frame/loop/framePipelines.ts`, `KIND_RULES.bloom.ask`): the
 * kernel's, the input's, and the transform's for the lines it makes at the sizes the view draws at
 * — the frames held until they landed where `held` (prepare's), else started, the image drawn
 * without the glow until they land —, and the program of the dirt mask's levels where it shows,
 * swapped in: the glow drawn without its mask until it lands (`askDirtMask`). Nothing else for the Gaussian glow: it costs nothing
 * then. The view's resolution is read apart (`KindSettings.peek`), as the frame reads it.
 */
export function askBloomPrograms(
  bloom: Bloom,
  device: GPUDevice,
  rt: WebgpuPagesRuntime,
  held: boolean,
) {
  if (dirtShows(bloom.dirtMask, bloom.intensity)) askDirtMask(device, rt.run.gate)
  if (bloom.method !== 'convolution') return
  const { gpu } = rt
  const { bloomResolutionShare } = gpu.kindSettings.peek('bloom', rt.context)
  askConvolutionPrograms(
    device,
    [gpu.displaySize, gpu.targetSize],
    bloomResolutionShare,
    bloom.convolution,
    held,
  )
}
