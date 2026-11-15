// A light's layer of the per-light mask (`shadowOnePassProjection` false) is filtered by the shadow mask
// denoise (`shadowDenoise`, on by default) once its shadow is complete — the tile pass, then the local
// lights' filter passes and the copy back, over the pixels the light reaches — before the contributors lay
// theirs (`perLightAfterLayer`, which `vsmProject.ts` hands the path); with no local pass, or no mask, the
// denoise takes no layer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../../deferred/compileLedger.ts'
import {
  VSM_DENOISE_PASS,
  VSM_DENOISE_TILES_PASS,
} from '../../../../diagnostic/time/stage/passLabels.ts'
import { arrayView, eachLayerView } from '../../../../gpu/core/textureViews.ts'
import { SHADOW_MAP_DEFAULTS_FOR_TEST } from '../denoise/denoise.fixture.ts'
import { PER_LIGHT_MASK_FORMAT } from '../projection/maskFormat.ts'
import type { VsmProjectionLight } from '../projection/projectionPass.ts'
import { perLightAfterLayer, type MaskContributor } from './maskContributors.ts'
import { releaseVsmDenoise, type DenoiseHolder } from '../denoise/denoisePass.ts'

/** The mask's side, and the pixels the light reaches: all of them. */
const SIZE = 16
const RECT = [0, 0, SIZE, SIZE] as const
const LIGHT = {} as VsmProjectionLight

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
  const afterLayer = perLightAfterLayer(f.device, {}, mask, denoise(2), [laid])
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
    `compute ${VSM_DENOISE_TILES_PASS}`,
    `compute ${VSM_DENOISE_PASS}`,
    'contributor',
  ])
  const filters = f.dispatches.filter((dispatch) => dispatch.entryPoint === 'vsmDenoise')
  assert.equal(filters.length, 3, 'the local lights’ two passes and the copy back into the layer')
})

test('no local pass, no denoise or no mask: the denoise takes no layer', () => {
  const { f, mask } = perLightMask()
  assert.equal(perLightAfterLayer(f.device, {}, mask, denoise(0), []), undefined, 'no local pass')
  assert.equal(perLightAfterLayer(f.device, {}, mask, undefined, []), undefined, 'no denoise')
  assert.equal(perLightAfterLayer(f.device, {}, undefined, denoise(2), []), undefined, 'no mask')
})

// What the denoise made for the shadow set it filters the masks of is the set's (`EngineVsm.denoise`), given back with it as
// the set's other passes give theirs (`releaseVsmDenoise` in `destroyEngineVsm`): a session's close leaves none of it.
test('what the denoise made for its set — its ring, its tile buffers, its scratch images — is given back with the set, each once', async () => {
  const { f, mask } = perLightMask()
  const held: DenoiseHolder = {}
  const afterLayer = perLightAfterLayer(f.device, held, mask, denoise(2), [])!
  const filter = () => afterLayer(f.device.createCommandEncoder(), LIGHT, mask.layers[1], RECT)
  filter()
  await pipelinesSettled(f.device)
  filter()
  const made = [...f.buffers, ...f.textures].filter(({ label }) =>
    label?.startsWith(VSM_DENOISE_PASS),
  )
  assert.equal(made.length, 8, 'the ring, the five tile buffers and the two scratch images')
  releaseVsmDenoise(held)
  assert.equal(held.denoise, undefined, 'the set holds none')
  const times = (resource: object) => f.destroyed.filter((gone) => gone === resource).length
  assert.deepEqual(
    made.filter((resource) => times(resource) !== 1).map(({ label }) => label),
    [],
    'each destroyed once',
  )
})
