import { defineModule } from '../descriptor.ts'

/**
 * The guides module: what a host draws over a world's image to work on it — the lines, dots and
 * helpers of `world.guides`, a grid, a box, an arm camera's lag markers — and, a part of its own
 * (`transform`), the transform controls' handles (`controls.transform`), drawn by code fetched the
 * first time one is shown. On unless a source switches it off, so a page that says nothing draws
 * its guides as it always did. Off, it holds nothing: no guide pass, no target, no pipeline, no
 * code fetched, no frame asked for a guide, and `world.raycast` meets none; the guides and the
 * controls a page made stay declared and are drawn again, as they stand, when it is switched back
 * on. The part `transform` off takes the controls' handles alone off the image and the pointer,
 * their code never fetched.
 */
export const GUIDES_MODULE = defineModule({
  name: 'guides',
  summary:
    "What a host draws over a world's image to work on it — its lines, dots and helpers, and the transform controls' handles, a part switched alone.",
  enabledByDefault: true,
  requires: [],
  parts: ['transform'],
})
