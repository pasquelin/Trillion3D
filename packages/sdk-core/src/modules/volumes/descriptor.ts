import { defineModule } from '../descriptor.ts'

/**
 * The volumes module: the heterogeneous volumes — smoke, fire, a medium a sparse volume texture
 * holds — a world's session declares, the shadows they cast and their composition over the image,
 * drawn by code fetched with the first image that holds one. On unless a source switches it off, so
 * a page that says nothing draws its volumes as it always did. Off, it holds nothing: no pass, no
 * program, no target, no per-view state, no file read and no code fetched; the volumes declared stay
 * in their store, and are drawn again as they stand when it is switched back on. It has no parts.
 */
export const VOLUMES_MODULE = defineModule({
  name: 'volumes',
  summary:
    'The heterogeneous volumes of a world — smoke, fire, a medium a sparse volume texture holds —, their shadows and their composition over the image.',
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { heterogeneousVolumes: false },
})
