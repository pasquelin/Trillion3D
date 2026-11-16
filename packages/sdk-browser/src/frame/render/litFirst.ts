// THE LIT IMAGE UNDER A VIEW OF A LIGHTING TERM (`LIT_VIEWS`: the reflections, the shadows, the
// lighting, the bounced light, the indirect diffuse light). The image a view keeps for the next
// image's stages — the reflections' screen and scene stages, the screen probes' screen traces, the
// screen-space tracing — is what they take for the lit world: under a view it is lit as beauty
// lights it, first, into that kept image, and the view's term is drawn after it into the HDR target
// the image goes on from. Beauty draws as it did: one comparison.
import type { LitImage } from '../../lighting/reflections/litImage.ts'

/** What the lit draw asks of the lighting (`createDeferredLighting`'s): the term its draws show
 *  from a point of an encoder on, and the draw of the lit image into a target. */
interface LitDraws {
  showLightView(encoder: GPUCommandEncoder, code: number): void
  light(encoder: GPUCommandEncoder, hdr: GPUTextureView, target?: readonly number[]): number
}

/** The kept image the view of the lighting term `view` lights as beauty first (`drawLit`): none
 *  for beauty (`view` 0), `kept` not even asked, nor where the view keeps none (`kept`). */
export const litFirstOf = (view: number, kept: () => LitImage | undefined) =>
  view === 0 ? undefined : kept()

/**
 * The lit image drawn into `hdr` at `size`, the lighting's term the one set for the image. Under a
 * view whose kept image is `first` (`litFirstOf`): the image the term set (beauty's, 0) first, into
 * `first`, held there by `hold` and adopted as it stands (`LitImage.written`); then, from this point
 * of `encoder` on, the view's term `view`, drawn into `hdr`. Returns the draws made.
 */
export function drawLit(
  deferred: LitDraws,
  encoder: GPUCommandEncoder,
  hdr: GPUTextureView,
  size: readonly number[],
  view: number,
  first: LitImage | undefined,
  hold: () => void,
) {
  let draws = 0
  if (first) {
    draws += deferred.light(encoder, first.image.view, size)
    hold()
    first.written = true
    deferred.showLightView(encoder, view)
  }
  return draws + deferred.light(encoder, hdr, size)
}
