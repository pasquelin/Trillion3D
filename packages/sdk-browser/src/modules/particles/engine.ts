/**
 * The particles' light door to the rest of the engine, in the browser: the world's particle set
 * (`createParticleSet`) — its emitters, the measurement's pools and its life, which the particles
 * module starts and stops —, which the world's parts make. What it reaches is in the base download
 * already; the step and the draw load behind the code families, and the frame reads them through
 * `gpu/`'s door (`check:module-borders`).
 */
export { createParticleSet } from './emitterSet.ts'
