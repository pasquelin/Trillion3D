/**
 * The particles' GPU part's light door to the rest of the engine: the frame's calls — the pools'
 * step asked at a frame's entry, encoded and drawn, and whether one moves — and the renderer's
 * particles' type, which the frame's GPU state holds. The step's and the draw's code load behind
 * the code families (`../particleCode.ts`): a type alone of it crosses here
 * (`check:module-borders`).
 */
export {
  askParticles,
  drawParticles,
  encodeParticles,
  particlesMoved,
} from './webgpuParticleFrame.ts'
export type { WebgpuParticles } from './webgpuParticles.ts'
