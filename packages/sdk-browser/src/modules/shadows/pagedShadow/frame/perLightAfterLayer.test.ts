// A light's layer of the per-light mask (`shadowOnePassProjection` false) is filtered by the shadow mask
// denoise (`shadowDenoise`, on by default) once its shadow is complete — the tile pass, then the local
// lights' filter passes and the copy back, over the pixels the light reaches — before the contributors lay
// theirs (`perLightAfterLayer`, which `pagedShadowProject.ts` hands the path); with no local pass, or no mask, the
// denoise takes no layer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import {
  PAGED_SHADOW_DENOISE_PASS,
  PAGED_SHADOW_DENOISE_TILES_PASS,
} from '../../../../diagnostic/time/stage/passLabels.ts'
import { arrayView, eachLayerView } from '../../../../gpu/core/textureViews.ts'
import { SHADOW_MAP_DEFAULTS_FOR_TEST } from '../denoise/denoise.fixture.ts'
import { PER_LIGHT_MASK_FORMAT } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import type { PagedShadowProjectionLight } from '../projection/projectionPass.ts'
import { perLightAfterLayer, type MaskContributor } from './maskContributors.ts'

/** The mask's side, and the pixels the light reaches: all of them. */
const SIZE = 16
const RECT = [0, 0, SIZE, SIZE] as const
const LIGHT = {} as PagedShadowProjectionLight

/** The kit's device and a per-light mask of two layers, as `ensureMask` makes one. */
function perLightMask() {
  const f = fakeDevice()
  const texture = f.device.createTexture({
    size: [SIZE, SIZE, 2],
    format: PER_LIGHT_MASK_FORMAT,
    usage:
      GPUTextureUsage.STORAGE_BINDING |
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.RENDER_ATTACHMENT,
  })
  return { f, mask: { texture, view: arrayView(texture), layers: eachLayerView(texture, 2) } }
}

/** The frame's denoise: `locals` passes over the local lights' masks, `suns` over the suns'. */
const denoise = (locals: number, suns = 1) => ({
  view: SHADOW_MAP_DEFAULTS_FOR_TEST.view,
  iterations: { suns, locals },
})

test('a light’s layer is denoised once its shadow is complete, with the local lights’ passes, before the contributors lay theirs', async () => {
  const { f, mask } = perLightMask()
  const laid: MaskContributor = { local: () => void f.commands.push('contributor'), holdKey: 1 }
  const afterLayer = perLightAfterLayer(f.device, mask, denoise(2), [laid])
  assert.ok(afterLayer, 'the layer is taken')
  const take = () => {
    f.commands.length = 0
    f.dispatches.length = 0
    afterLayer(f.device.createCommandEncoder(), LIGHT, mask.layers[1], RECT)
    return [...f.commands]
  }
  // The kernels compile first: the layer stays as its projection wrote it meanwhile.
  assert.deepEqual(take(), ['contributor'])
  await pipelinesSettled(f.device)
  assert.deepEqual(take(), [
    `compute ${PAGED_SHADOW_DENOISE_TILES_PASS}`,
    `compute ${PAGED_SHADOW_DENOISE_PASS}`,
    'contributor',
  ])
  const filters = f.dispatches.filter((dispatch) => dispatch.entryPoint === 'pagedShadowDenoise')
  assert.equal(filters.length, 3, 'the local lights’ two passes and the copy back into the layer')
})

test('no local pass, no denoise or no mask: the denoise takes no layer', () => {
  const { f, mask } = perLightMask()
  assert.equal(perLightAfterLayer(f.device, mask, denoise(0), []), undefined, 'no local pass')
  assert.equal(perLightAfterLayer(f.device, mask, undefined, []), undefined, 'no denoise')
  assert.equal(perLightAfterLayer(f.device, undefined, denoise(2), []), undefined, 'no mask')
})
