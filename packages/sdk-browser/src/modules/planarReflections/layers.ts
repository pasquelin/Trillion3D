import type { TranslucencyTargets } from '../../blend/translucency.ts'
import { putVec4 } from '../../gpu/core/fieldLayout.ts'
import { standInTexture } from '../../gpu/core/standIns.ts'
import { PLANAR_PREFILTER_LAYOUT } from './wgsl.ts'

/**
 * THE LAYERS A MIRRORED VIEW COMPOSED, AS ITS PREFILTER READS THEM (`wgsl.ts`, `planarLayers`): the transparents and the particles write no
 * depth, so where they lie over the mirrored view's sky the prefilter takes their light and what they cover from the translucency targets they
 * were drawn into (`TranslucencyTargets`: the light in red, green and blue, the transmittance in alpha), the first set and the late one — read
 * once the view composed them (`composed`), before its next image draws into them.
 */

/** An image of no layers: one texel of no light that lets the whole scene through, `(0, 0, 0, 1)`; its holder gives it back. */
export function noLayersImage(device: GPUDevice) {
  const texture = standInTexture(device, 'Trillion3D planar reflection no layers', 'rgba8unorm', {
    texels: new Uint8Array([0, 0, 0, 255]),
  })
  return { texture, view: texture.createView() }
}

/** Whether the view composed the layers of `set` this image (`TranslucencyTargets.composed`) — under the water too,
 *  where they are composed at once and forgotten after —: else what the targets hold is another image's. */
const composed = (set: TranslucencyTargets | undefined): set is TranslucencyTargets =>
  set?.composed === true

/** What a coordinate `k` of the lit image (`image` pixels drawn in a target of `allocated`) is multiplied by to read the layers of `set`,
 *  drawn at `drawn` pixels of their `extent`; 0 where the view composed none (`composed`). */
const layerScale = (
  set: TranslucencyTargets | undefined,
  image: readonly number[],
  allocated: readonly number[],
  k: number,
) => (composed(set) ? (allocated[k] / image[k]) * (set.drawn[k] / set.extent[k]) : 0)

/** The views of the layers `translucency` holds — its own set, then its late one — the prefilter reads, written into `into`, the image
 *  of no layers `none` where the view composed none (`noLayersImage`), their scales written into the prefilter's block `words`
 *  (`layers`). Nothing made: it runs at each image of each mirror. */
export function prefilterLayers(
  none: GPUTextureView,
  words: Float32Array,
  translucency: TranslucencyTargets | undefined,
  image: readonly number[],
  allocated: readonly number[],
  into: { layers: GPUTextureView; lateLayers: GPUTextureView },
) {
  const late = translucency?.late
  putVec4(
    words,
    PLANAR_PREFILTER_LAYOUT.at.layers,
    layerScale(translucency, image, allocated, 0),
    layerScale(translucency, image, allocated, 1),
    layerScale(late, image, allocated, 0),
    layerScale(late, image, allocated, 1),
  )
  into.layers = composed(translucency) ? translucency.colorView : none
  into.lateLayers = composed(late) ? late.colorView : none
}
