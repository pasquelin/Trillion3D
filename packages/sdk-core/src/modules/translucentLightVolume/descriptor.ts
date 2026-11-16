import { defineModule } from '../descriptor.ts'

/**
 * The translucent light volume module: the translucent light volume — two nested cascades of cells
 * around the camera into which every light is injected, each image, and that the see-through
 * surfaces whose material is lit from it (`translucencyLighting`: `'volume'`, `'volumetric'`,
 * `'volumetricNonDirectional'`, the default of a material made in code) read in place of lighting
 * each pixel by every light —, made by code fetched the first time an image of a session whose
 * blended surfaces are lit from it wants it. On unless a source switches it off, so a page that
 * says nothing lights its glass as it always did. A switch over the volume's setting
 * `translucentLightVolume`, never in its place: while it runs, the settings as every layer resolves
 * them (a saved scene, a quality level, the page, the editor) decide, as before the module. Off, no
 * volume is made whatever they say — the image is the one `translucentLightVolume: false` draws: the
 * surfaces lit from it read black, those lit forward are lit as before —: nothing of its code is
 * fetched and its passes hold nothing on the GPU. The surfaces stay declared and are lit from the
 * volume again when it is switched back on. It has no parts.
 */
export const TRANSLUCENT_LIGHT_VOLUME_MODULE = defineModule({
  name: 'translucentLightVolume',
  summary:
    'The translucent light volume: the field of light around the camera the see-through surfaces lit from it read, its passes fetched with the first image that makes it.',
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { translucentLightVolume: false },
})
