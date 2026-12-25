import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { WaterTargets } from '../waterTargets.ts'
import type { WaterFrame } from './waterFrame.ts'

/** Whether the image is drawn smaller than its display and accumulated: what the bed's motion and its samples' places are for. */
const waterBedFollowed = ({ gpu }: Pick<WebgpuPagesRuntime, 'gpu'>) =>
  !!gpu.temporal?.frame.active &&
  (gpu.targetSize[0]! < gpu.displaySize[0]! || gpu.targetSize[1]! < gpu.displaySize[1]!)

/** Whether this image draws the bed's motion over the water's vectors: they are measured and drawn (`thinWaterVelocityOutputPass`), a
 *  temporal pass draws a larger display with them, and the water's depth lies apart from the scene's (`thinWaterDepthPrepass`), which
 *  alone tells the bed from the surface. */
export const waterBedMoves = ({ rt, settings, prepass }: WaterFrame) =>
  prepass &&
  settings.thinWaterVelocityOutputPass !== 'none' &&
  !!rt.gpu.velocity?.measured &&
  waterBedFollowed(rt)

/** Whether the water of this image reads its bed at the nearest texel of the scene's copy and says where (`waterNearest`): in an image
 *  drawn smaller than its display, once the temporal pass's update that takes a sample where it was read is compiled, the copy at the
 *  image's own size. Between four texels otherwise. */
export const waterPlaced = (
  rt: Pick<WebgpuPagesRuntime, 'gpu' | 'run'>,
  { factor }: Pick<WaterTargets, 'factor'>,
) => factor === 1 && waterBedFollowed(rt) && rt.gpu.temporal!.places(rt.run.gate)
