import { defineModule } from '../descriptor.ts'

/**
 * The baked light module: the light the compiler precomputed into a scene's cache, its volumetric
 * lightmap (`volumetric-lightmap.bin`) — the indirect light of the stationary lights and the whole
 * light of the static ones at every point of the volume, which the lit image of movable objects,
 * the capsule shadows' light directions, the fog's static term and the hair strands' static light
 * read, its finest bricks streamed around the view. On unless a source switches it off, so a page
 * that says nothing draws its baked scenes as it always did. Off, the lightmap is neither read from
 * the cache nor made on the GPU, and every reader of it answers black — the image a scene baked with
 * none draws, the image the `volumetricLightmap` setting off draws —; a scene that carries none
 * draws the same image either way. Nothing is refused: the `volumetricLightmap…` settings stay as
 * written, and the lightmap is read again where it is switched back on. It has no parts.
 */
export const BAKED_LIGHT_MODULE = defineModule({
  name: 'bakedLight',
  summary:
    "The baked light: the volumetric lightmap a compiled scene's cache carries, read by the lit image, the capsule shadows, the fog and the hair strands; off, every reader of it answers black.",
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { volumetricLightmap: false },
})
