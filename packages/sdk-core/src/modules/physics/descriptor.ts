import { defineModule } from '../descriptor.ts'

/**
 * The physics module: the world's simulation, run in a worker on the physics' own code, fetched on
 * demand the first time it starts. Off unless a source switches it on (`createWorld`'s `physics`,
 * `world.physics.enabled`, `world.modules`). Off, it holds nothing: no session, no worker, no
 * WebAssembly, no physics code fetched; the bodies, joints and settings declared stay declared, and
 * are simulated again when it is switched back on. It has no parts yet: its sub-features become
 * parts as they are made separable.
 */
export const PHYSICS_MODULE = defineModule({
  name: 'physics',
  summary:
    'The simulation of the bodies, joints, vehicles, ragdolls and water of a world, in a worker, with its scene queries.',
  enabledByDefault: false,
  requires: [],
  parts: [],
})
