import { denoiseLayer, type DenoisePenumbra, type DenoiseView } from '../denoise/denoisePass.ts'
import type { DenoiseHolder } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import type { PerLightInputs } from '../projection/perLightPass.ts'
import type { PagedShadowProjectionLight } from '../projection/projectionPass.ts'
import type { PagedShadowPerLightMask } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMask.ts'
import type { PagedShadowFrame } from './pagedShadowProject.ts'

/**
 * A SHADOW THAT IS LAID INTO THE LIGHTS' MASKS BESIDE THE VIRTUAL MAPS' PROJECTION: the translucent object shadows today (`pagedShadowObjectShadow.ts`). The projector walks the
 * contributors of the frame at each of the places the masks are made, instead of knowing each shadow: a local light's layer on the per-light path, the layers of the one-pass
 * path's packed lanes, the suns' mask, and the key the held projection compares. A contributor's shadow is smooth and the same at every image: it is laid after the
 * shadow mask denoise (`../denoise/`) where the masks are filtered layer by layer (a local light's layer, the suns' mask); the one-pass lanes are packed by the
 * projection itself, before it.
 */
export interface MaskContributor {
  /** A local light's layer of the per-light mask, once its projection is encoded and denoised, with the rectangle of pixels it reaches (the first column and row, one past the last). */
  local?(
    encoder: GPUCommandEncoder,
    light: PagedShadowProjectionLight,
    layer: GPUTextureView,
    rect: readonly [number, number, number, number],
  ): void
  /** The layers the one-pass path reads where it packs a light's share, a view each local light of `lights` after the suns. */
  onePassLayer?(
    frame: PagedShadowFrame,
    encoder: GPUCommandEncoder,
    lights: readonly PagedShadowProjectionLight[],
    layers: readonly GPUTextureView[],
  ): void
  /** The suns' mask, once the suns' projection is encoded and denoised: the first `suns` lights of `lights` are the suns, a layer each. */
  sun?(
    encoder: GPUCommandEncoder,
    lights: readonly PagedShadowProjectionLight[],
    suns: number,
    sunMask: GPUTextureView,
  ): void
  /** What the held projection compares for this frame (`pagedShadowProjectionHold.ts`): 0 where the contributor adds nothing, else a key that moves with what it adds. */
  readonly holdKey: number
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
  mask: PagedShadowPerLightMask | undefined,
  denoise: MaskDenoise | undefined,
  contributors: readonly MaskContributor[],
): PerLightInputs['afterLayer'] {
  if (!mask || (!denoise?.iterations.locals && !contributors.length)) return undefined
  const after = afterLayerOf(mask)
  after.device = device
  after.held = held
  after.denoise = denoise
  after.contributors = contributors
  after.size[0] = mask.texture.width
  after.size[1] = mask.texture.height
  return after.run
}

/** What a mask's layers are given once complete (`perLightAfterLayer`), this frame's: its device, what the
 *  denoise keeps, the denoise, the contributors and the mask's size, written over at each frame; its callback made with it. */
interface AfterLayer {
  device: GPUDevice
  held: DenoiseHolder
  denoise: MaskDenoise | undefined
  contributors: readonly MaskContributor[]
  readonly size: [number, number]
  readonly run: NonNullable<PerLightInputs['afterLayer']>
}

/** Each mask's record, made once: a frame hands its layers one callback, where each made closures. */
const afterLayers = new WeakMap<PagedShadowPerLightMask, AfterLayer>()

function afterLayerOf(mask: PagedShadowPerLightMask) {
  return afterLayers.get(mask) ?? afterLayerMade(mask)
}

/** `mask`'s record (`afterLayers`), made and kept. Apart from the lookup: a function whose
 *  variables a closure captures makes their context at each call, so the lookup that finds the
 *  record made would allocate one at every frame. */
function afterLayerMade(mask: PagedShadowPerLightMask) {
  const made: AfterLayer = {
    device: undefined as never,
    held: undefined as never,
    denoise: undefined,
    contributors: [],
    size: [0, 0],
    // The layer filtered by the local lights' passes, then the contributors' shadows laid, in that order.
    run: (encoder, light, layer, rect) => {
      const { denoise, contributors } = made
      if (denoise?.iterations.locals)
        denoiseLayer(
          made.device,
          made.held,
          encoder,
          denoise.view,
          denoise.iterations.locals,
          layer,
          made.size,
          rect,
        )
      for (let k = 0; k < contributors.length; k++)
        contributors[k].local?.(encoder, light, layer, rect)
    },
  }
  afterLayers.set(mask, made)
  return made
}

/** The key of the contributors the held projection compares: 0 for none. */
export function contributorsHoldKey(contributors: readonly MaskContributor[]) {
  let key = 0
  for (const c of contributors) key = (key * 31 + c.holdKey) % 2147483647
  return key
}
