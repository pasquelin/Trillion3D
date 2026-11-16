import { defineModule } from '../descriptor.ts'

/**
 * The automatic exposure module: the eye's adaptation — the image measured on the GPU each frame,
 * by its histogram or the basic method's grid, and the exposure brought toward the brightness it
 * asks over the world's time —, its measure drawn by code fetched the first time an image whose
 * exposure is measured wants it. On unless a source switches it off, so a page that says nothing
 * adapts its exposure as it always did. A switch over the scene's exposure (`'auto'`) and the
 * setting `exposureMethod`, never in their place: while it runs they decide as before the module —
 * a number or the manual method holds the exposure, nothing measured. Off, nothing is measured
 * whatever they say: an automatic exposure is held as the manual method holds it, from the
 * camera's settings, the bias and the compensation curve, so the image is the one a page that set
 * `exposureMethod: 'manual'` draws; nothing of its code is fetched and no view holds a measure. The
 * settings stay as written and the adaptation starts again from the held exposure when it is
 * switched back on. It has no parts.
 */
export const AUTO_EXPOSURE_MODULE = defineModule({
  name: 'autoExposure',
  summary:
    "The automatic exposure: the image measured on the GPU each frame and the exposure adapted toward the brightness it asks, as an eye adapts; off, the exposure is held as the manual method holds it.",
  enabledByDefault: true,
  requires: [],
  parts: [],
  switches: { exposureMethod: 'manual' },
})
