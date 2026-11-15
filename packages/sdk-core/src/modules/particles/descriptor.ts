import { defineModule } from '../descriptor.ts'

/**
 * The particles module: the emitters a page adds (`world.particles.add`), their pools' step and
 * draw on the GPU, whose code is fetched the first time a pool is drawn. On unless a source switches
 * it off, so a page that says nothing of it draws its particles as it always did. Off, it holds
 * nothing: no pool attached to the world's frames, no hook, no code fetched, nothing on the GPU; the
 * emitters added stay declared, and start again from their beginning, in the order added, when it
 * is switched back on. It has no parts.
 */
export const PARTICLES_MODULE = defineModule({
  name: 'particles',
  summary:
    'The particle emitters of a world, their pools stepped and drawn on the GPU, their code fetched with the first pool drawn.',
  enabledByDefault: true,
  requires: [],
  parts: [],
})
