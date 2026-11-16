import { denoiseLayer, type DenoisePenumbra, type DenoiseView } from '../denoise/denoisePass.ts'
import type { DenoiseHolder } from '../../../../lighting/shadows/vsm/denoise/denoiseHeld.ts'
import type { PerLightInputs } from '../projection/perLightPass.ts'
import type { VsmProjectionLight } from '../projection/projectionPass.ts'
import type { VsmPerLightMask } from '../../../../lighting/shadows/vsm/frame/vsmMask.ts'
import type { VsmFrame } from './vsmProject.ts'
import { afterBoth } from './vsmSelfShadow.ts'

/**
 * A SHADOW THAT IS LAID INTO THE LIGHTS' MASKS BESIDE THE VIRTUAL MAPS' PROJECTION: the translucent object shadows today (`vsmObjectShadow.ts`). The projector walks the
 * contributors of the frame at each of the places the masks are made, instead of knowing each shadow: a local light's layer on the per-light path, the layers of the one-pass
 * path's packed lanes, the suns' mask, and the key the held projection compares. A contributor's shadow is smooth and the same at every image: it is laid after the
 * shadow mask denoise (`../denoise/`) where the masks are filtered layer by layer (a local light's layer, the suns' mask); the one-pass lanes are packed by the
 * projection itself, before it.
 */
export interface MaskContributor {
  /** A local light's layer of the per-light mask, once its projection is encoded and denoised, with the rectangle of pixels it reaches (the first column and row, one past the last). */
  local?(
    encoder: GPUCommandEncoder,
    light: VsmProjectionLight,
    layer: GPUTextureView,
    rect: readonly [number, number, number, number],
  ): void
  /** The layers the one-pass path reads where it packs a light's share, a view each local light of `lights` after the suns. */
  onePassLayer?(
    frame: VsmFrame,
    encoder: GPUCommandEncoder,
    lights: readonly VsmProjectionLight[],
    layers: readonly GPUTextureView[],
  ): void
  /** The suns' mask, once the suns' projection is encoded and denoised: the first `suns` lights of `lights` are the suns, a layer each. */
  sun?(
    encoder: GPUCommandEncoder,
    lights: readonly VsmProjectionLight[],
    suns: number,
    sunMask: GPUTextureView,
  ): void
  /** What the held projection compares for this frame (`vsmProjectionHold.ts`): 0 where the contributor adds nothing, else a key that moves with what it adds. */
  readonly holdKey: number
}

/** The callback the per-light path takes of the contributors that lay a layer (`perLightAfterLayer`). */
const contributorsLocal =
  (contributors: readonly MaskContributor[]) =>
  (
    encoder: GPUCommandEncoder,
    light: VsmProjectionLight,
    layer: GPUTextureView,
    rect: readonly [number, number, number, number],
  ) => {
    for (const c of contributors) c.local?.(encoder, light, layer, rect)
  }

/** The shadow mask denoise of a frame (`shadowDenoise`): the camera and target its filter reconstructs pixels with, and its passes
 *  over the suns' masks and over the local lights' (none for a kind of light that takes no ray); and the penumbra the suns' disk
 *  spreads where they take none (`sunPenumbraOf`), which no denoise is. */
export type MaskDenoise = {
  view: DenoiseView
  iterations: { suns: number; locals: number }
  penumbra?: DenoisePenumbra
}

/** The callback the per-light path takes once a light's layer of `mask` is complete (`PerLightInputs.afterLayer`): the shadow mask
 *  denoise filters the layer over the pixels the light reaches with the local lights' passes and what `held` keeps for them, then
 *  the contributors lay their shadows, which need none; none without a mask, or with neither. */
export function perLightAfterLayer(
  device: GPUDevice,
  held: DenoiseHolder,
  mask: VsmPerLightMask | undefined,
  denoise: MaskDenoise | undefined,
  contributors: readonly MaskContributor[],
): PerLightInputs['afterLayer'] {
  return (
    mask &&
    afterBoth(
      denoise?.iterations.locals
        ? (encoder, _light, layer, rect) =>
            denoiseLayer(
              device,
              held,
              encoder,
              denoise.view,
              denoise.iterations.locals,
              layer,
              [mask.texture.width, mask.texture.height],
              rect,
            )
        : undefined,
      contributors.length ? contributorsLocal(contributors) : undefined,
    )
  )
}

/** The key of the contributors the held projection compares: 0 for none. */
export function contributorsHoldKey(contributors: readonly MaskContributor[]) {
  let key = 0
  for (const c of contributors) key = (key * 31 + c.holdKey) % 2147483647
  return key
}
