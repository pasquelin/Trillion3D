/**
 * The particles' GPU part's light door to the rest of the engine: the frame's calls — the pools'
 * step asked at a frame's entry, encoded and drawn, whether one moves, and the release of the
 * renderer's particles at a session's close and at the module's stop — and the renderer's
 * particles' type, which the frame's GPU state holds. The step's and the draw's code load behind
 * the code families (`../particleCode.ts`): a type alone of it crosses here
 * (`check:module-borders`).
 */
export {
  askParticles,
  drawParticles,
  encodeParticles,
  particlesMoved,
  releaseParticles,
} from './webgpuParticleFrame.ts'
export type { WebgpuParticles } from './webgpuParticles.ts'
