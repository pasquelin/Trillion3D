import type { TranslucencyTargets } from '../../blend/translucency.ts'
import { putVec4 } from '../../gpu/core/fieldLayout.ts'
import { PLANAR_PREFILTER_LAYOUT } from './wgsl.ts'

/**
 * THE LAYERS A MIRRORED VIEW COMPOSED, AS ITS PREFILTER READS THEM (`wgsl.ts`, `planarLayers`): the transparents and the particles write no
 * depth, so where they lie over the mirrored view's sky the prefilter takes their light and what they cover from the translucency targets they
 * were drawn into (`TranslucencyTargets`: the light in red, green and blue, the transmittance in alpha), the first set and the late one — read
 * once the view composed them, before its next image draws into them.
 */

/** An image of no layers: one texel of no light that lets the whole scene through, `(0, 0, 0, 1)`; its holder gives it back. */
export function noLayersImage(device: GPUDevice) {
  const texture = device.createTexture({
    label: 'Trillion3D planar reflection no layers',
    size: [1, 1],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  device.queue.writeTexture({ texture }, new Uint8Array([0, 0, 0, 255]), { bytesPerRow: 4 }, [1, 1])
  return { texture, view: texture.createView() }
}

/** The layers of `set` the view composed this image (`phase` shown) — its view, and what a coordinate of the lit image (`image` pixels drawn
 *  in a target of `allocated`) is multiplied by to read them: the layers drawn at `drawn` pixels of their `extent` —, else none: what the
 *  targets hold is another image's. */
function composedLayers(
  set: TranslucencyTargets | undefined,
  image: readonly number[],
  allocated: readonly number[],
) {
  if (set?.phase !== 'shown') return undefined
  const scale = (k: number) => (allocated[k] / image[k]) * (set.drawn[k] / set.extent[k])
  return { view: set.colorView, x: scale(0), y: scale(1) }
}

/** The views of the layers `translucency` holds — its own set, then its late one — the prefilter reads, the image of no layers `none` where
 *  the view composed none (`noLayersImage`), their scales written into the prefilter's block `words` (`layers`). */
export function prefilterLayers(
  none: GPUTextureView,
  words: Float32Array,
  translucency: TranslucencyTargets | undefined,
  image: readonly number[],
  allocated: readonly number[],
) {
  const first = composedLayers(translucency, image, allocated),
    late = composedLayers(translucency?.late, image, allocated)
  putVec4(
    words,
    PLANAR_PREFILTER_LAYOUT.at.layers,
    first?.x ?? 0,
    first?.y ?? 0,
    late?.x ?? 0,
    late?.y ?? 0,
  )
  return [first?.view ?? none, late?.view ?? none] as const
}
