import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { WaterSettings, WaterTargets } from '../waterTargets.ts'
import type { WaterFrame } from './waterFrame.ts'

/** Whether the image is drawn smaller than its display and accumulated: what the bed's motion and its samples' places are for. Not where
 *  the image before laid something on the lit image over the water apart from the layers' targets (`laidOverWater`): the temporal pass cannot
 *  tell where it begins (`placeHoldWgsl.ts`), and a history that follows the bed would carry its edge away. */
const waterBedFollowed = ({ gpu }: Pick<WebgpuPagesRuntime, 'gpu'>) =>
  !!gpu.temporal?.frame.active &&
  !gpu.temporal.frame.laidBefore &&
  (gpu.targetSize[0]! < gpu.displaySize[0]! || gpu.targetSize[1]! < gpu.displaySize[1]!)

/** Whether this image draws the bed's motion over the water's vectors: they are measured and drawn (`thinWaterVelocityOutputPass`), a
 *  temporal pass draws a larger display with them, and the water's depth lies apart from the scene's (`thinWaterDepthPrepass`), which
 *  alone tells the bed from the surface. Only where the water tells of its bed (`waterPlaced`). */
export const waterBedMoves = ({ rt, settings, prepass, placed }: WaterFrame) =>
  placed > 0 &&
  prepass &&
  settings.thinWaterVelocityOutputPass !== 'none' &&
  !!rt.gpu.velocity?.measured

/** What the water of this image tells the temporal pass of its bed: 1 where it reads it at the nearest texel of the scene's copy and says
 *  where (`waterNearest`), the copy at the image's own size; 2 where it reads between four texels of a smaller copy, and says that it
 *  shows its bed alone; 0 nothing, unless `thinWaterSteadyBed` asks it, and where the image is not drawn smaller than its display, the programs that take a sample where it was
 *  read are not compiled, or something is laid on the image over the water (`waterBedFollowed`). */
export const waterPlaced = (
  rt: Pick<WebgpuPagesRuntime, 'gpu' | 'run'>,
  { factor }: Pick<WaterTargets, 'factor'>,
  { thinWaterSteadyBed }: Pick<WaterSettings, 'thinWaterSteadyBed'>,
) => {
  if (!thinWaterSteadyBed || !waterBedFollowed(rt)) return 0
  if (!rt.gpu.temporal!.places(rt.run.gate)) return 0
  return factor === 1 ? 1 : 2
}
