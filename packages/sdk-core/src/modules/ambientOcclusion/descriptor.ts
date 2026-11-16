import { defineModule } from '../descriptor.ts'

/**
 * The ambient occlusion module: the screen-space occlusion of the ambient light — the disc search,
 * the horizon search and the ray-traced occlusion, one byte a pixel the lit passes multiply the
 * emission, the sky light's diffuse and, where asked, the screen probes' light by —, drawn by code
 * fetched the first time an image that may draw it wants it. On unless a source switches it off,
 * so a page that says nothing draws its occlusion as it always did. A switch over the occlusion's
 * settings (`ambientOcclusion…`, `rayTracedAmbientOcclusion…`), never in their place: while it
 * runs they decide as before — a saved scene, a quality level, the page or the editor that turns
 * the occlusion off still turns it off —; off, no view draws it whatever they say, its ray-traced
 * method's included: no pass, no target, no code fetched, and the lighting applies none, the image
 * the settings' `ambientOcclusion: false` draws where no ray-traced occlusion is asked. Its
 * settings stay as written, read again when it is switched back on. It has no parts.
 */
export const AMBIENT_OCCLUSION_MODULE = defineModule({
  name: 'ambientOcclusion',
  summary:
    'The screen-space ambient occlusion — the disc search, the horizon search and the ray-traced occlusion — that darkens the ambient light, its passes fetched with the first image that wants them.',
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { ambientOcclusion: false, rayTracedAmbientOcclusion: 'off' },
})
