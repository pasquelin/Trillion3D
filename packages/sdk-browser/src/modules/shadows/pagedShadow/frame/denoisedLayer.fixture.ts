// A light's layer of the per-light mask on the stand-in device, filtered by the shadow mask denoise
// (`perLightAfterLayer`) for a holder of its state — a shadow set, or a record standing for one.
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import { PAGED_SHADOW_DENOISE_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'
import { arrayView, eachLayerView } from '../../../../gpu/core/textureViews.ts'
import { SHADOW_MAP_DEFAULTS_FOR_TEST } from '../denoise/denoise.fixture.ts'
import { PER_LIGHT_MASK_FORMAT } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import type { PagedShadowProjectionLight } from '../projection/projectionPass.ts'
import type { DenoiseHolder } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { perLightAfterLayer } from './maskContributors.ts'

/** The mask's side: the light reaches all its pixels. */
export const SIZE = 16
/** A light the layer is filtered for: the filter reads nothing of it. */
export const LIGHT = {} as PagedShadowProjectionLight

/** The kit's device and a per-light mask of two layers, `side` × `side`, as `ensureMask` makes one. */
export function perLightMask(side = SIZE, f = fakeDevice()) {
  const texture = f.device.createTexture({
    size: [side, side, 2],
    format: PER_LIGHT_MASK_FORMAT,
    usage:
      GPUTextureUsage.STORAGE_BINDING |
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.RENDER_ATTACHMENT,
  })
  return { f, mask: { texture, view: arrayView(texture), layers: eachLayerView(texture, 2) } }
}

/** The frame's denoise: `locals` passes over the local lights' masks, `suns` over the suns'. */
export const denoise = (locals: number, suns = 1) => ({
  view: SHADOW_MAP_DEFAULTS_FOR_TEST.view,
  iterations: { suns, locals },
})

/** A light's layer of a `side` × `side` mask filtered, all of it, on the kit's device `f` for
 *  `held` once its kernels compiled; what the denoise has made so far (`made`), the kit's
 *  stand-ins read as the device's resources. */
export async function filteredLayer(side = SIZE, f = fakeDevice(), held: DenoiseHolder = {}) {
  const { mask } = perLightMask(side, f)
  const afterLayer = perLightAfterLayer(f.device, held, mask, denoise(2), [])!
  const filter = () =>
    afterLayer(f.device.createCommandEncoder(), LIGHT, mask.layers[1], [0, 0, side, side])
  filter()
  await pipelinesSettled(f.device)
  filter()
  const made = () => {
    const all = [...f.buffers, ...f.textures] as unknown as (GPUBuffer | GPUTexture)[]
    return all.filter(({ label }) => label?.startsWith(PAGED_SHADOW_DENOISE_PASS))
  }
  return { f, held, made }
}
