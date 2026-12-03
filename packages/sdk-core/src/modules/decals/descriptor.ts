import { defineModule } from '../descriptor.ts'

/**
 * The decals module: the decals projected on the opaque surfaces — the meshes that wear a decal
 * material (`material.deferredDecal`) and the decals a session declares —, laid over the surfaces
 * before they are lit and their emissions added once they are, by code fetched with the first image
 * of a world that holds one. On unless a source switches it off, so a page that says nothing draws
 * its decals as it always did. Off, it holds nothing: no decal laid, no emission added, no program,
 * no uniform, no code fetched; the decals stay declared, and are drawn again as they stand when it
 * is switched back on. It has no parts.
 */
export const DECALS_MODULE = defineModule({
  name: 'decals',
  summary:
    'The decals projected on the opaque surfaces, laid before they are lit and their emissions added once they are, their code fetched with the first image that holds one.',
  enabledByDefault: true,
  requires: [],
  parts: [],
})
