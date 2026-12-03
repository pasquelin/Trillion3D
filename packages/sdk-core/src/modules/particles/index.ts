// The particles' public face in the core: the types a page writes an emitter with — its spec, its
// update, its spawn and modules, its pool's shape and blend (`sdk-browser/src/index.ts`). The
// browser's is `sdk-browser/src/modules/particles/index.ts`. Types alone.
export type { ParticleEmitterSpec, ParticleEmitterUpdate, ParticleSpawn } from './emitter.ts'
export type * from './particleModules.ts'
export type { ParticleBlend } from './particles.ts'
export type { ParticlePoolSpec, ParticleSpace } from './poolShape.ts'
