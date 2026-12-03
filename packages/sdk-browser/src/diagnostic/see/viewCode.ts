// The diagnostic code, a family on demand (`../../session/host/families.ts`, #1353): the WebGPU feedback A/B
// measurements, the frame inspection, the reader of why each image was drawn, the reader of the
// frame's time and what an HLOD cell stands for, one module so that the CDN bundle makes one chunk
// of it.
export {
  captureFeedbackAb,
  feedbackAbResidency,
  prepareFeedbackAb,
  setFeedbackTargetAb,
} from '../experiments/feedback/feedbackAb.ts'
export { feedbackAbSpatial } from '../experiments/feedback/feedbackSpatial.ts'
export { inspectFrame } from '../inspection/read.ts'
export { openWhy } from '../why/window.ts'
export { openTime } from '../time/window.ts'
export { hlodCellInfo, hlodCellsOf } from '../world/hlodCellInfo.ts'
