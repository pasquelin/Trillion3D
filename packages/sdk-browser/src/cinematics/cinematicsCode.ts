// The cinematics family: the sequencer and the cine camera, one chunk of the CDN bundle fetched on
// first use (`animation.sequence`, `animation.curve`, `camera.cine`): a page that plays no sequence
// downloads none of it. The world's frame moves a playing sequence through the core's one hook
// (`sdk-core/src/world/animation/sequenceSteps.ts`).
export { createSequence } from '../../../sdk-core/src/world/sequence/sequenceTracks.ts'
export { createCurve } from '../../../sdk-core/src/world/sequence/curve.ts'
export { CineCamera } from '../../../sdk-core/src/world/camera/cine/cineCamera.ts'
