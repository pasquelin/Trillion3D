import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { holdWebgpuFrame, imageDrawn } from './hold.ts'
import { WORLD_TIME } from '../../materials/graph/clocks.ts'

/** The hold of a frame whose image, where it asks one, is submitted: recorded as the frame entry
 *  records it then (`imageDrawn`, `../render/gpuCut.ts`). Whether it held. */
export function holdFrame(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const held = holdWebgpuFrame(rt, device)
  if (!held) imageDrawn(rt)
  return held
}

/** A term and a work that move by the world's time, each set on a runtime, named by the reason it
 *  draws by: a material graph that animates, and the beauty image's exposure still adapting. */
export const CLOCKED = {
  graphsAnimated: (rt: WebgpuPagesRuntime) => void (rt.vis.graphsAnimated = WORLD_TIME),
  exposure: (rt: WebgpuPagesRuntime) => {
    rt.run.diagnostic = 'beauty'
    rt.gpu.exposure = { moving: true, changed: () => false } as never
  },
}
