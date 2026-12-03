import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { holdWebgpuFrame, imageDrawn } from './hold.ts'

/** The hold of a frame whose image, where it asks one, is submitted: recorded as the frame entry
 *  records it then (`imageDrawn`, `../render/gpuCut.ts`). Whether it held. */
export function holdFrame(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const held = holdWebgpuFrame(rt, device)
  if (!held) imageDrawn(rt)
  return held
}
