import { defineModule } from '../descriptor.ts'

/**
 * The sorted translucency module: the per-pixel sorting of the see-through layers of the `normal` and
 * `additive` modes — each pixel's fragments collected with their light and transmittance in buffers
 * of the image, then composed front to back in place of being blended in drawing order —, made by
 * code fetched the first time an image of a session whose blend programs collect them wants it. On
 * unless a source switches it off, so a page that says nothing draws as it always did: the project
 * switch `sortedTranslucentPixels` is off by default, and a world that never turns it on never fetches the
 * code. A switch over `sortedTranslucentPixels`, never in its place: while it runs, the settings as every
 * layer resolves them (a saved scene, the page, the editor) decide, as before the module. Off, the
 * layers are blended in drawing order whatever they say — the image is the one `sortedTranslucentPixels:
 * false` draws: the blend programs built without the stage that collects —: nothing of its code is
 * fetched and its passes hold nothing on the GPU. The settings stay as written and sort the layers
 * again when it is switched back on. It has no parts.
 */
export const SORTED_TRANSLUCENCY_MODULE = defineModule({
  name: 'sortedTranslucency',
  summary:
    'The per-pixel sorting of the see-through layers, composed front to back where the project asks it, its passes fetched with the first image that sorts.',
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { sortedTranslucentPixels: false },
})
