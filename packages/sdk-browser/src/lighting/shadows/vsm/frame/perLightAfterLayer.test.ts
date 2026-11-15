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
import {
  denoiseGrowth,
  denoiseHeldBytes,
  releaseVsmDenoise,
  type DenoiseHolder,
} from '../denoise/denoisePass.ts'
import { engineVsmBytes } from './vsmStats.ts'
import type { EngineVsm } from './engineVsm.ts'
import { madeBytesOf } from '../../../../gpu/core/textureBytes.ts'
import { destroyRetired } from '../../../../gpu/core/frameRetire.ts'
import { opened } from '../../../../gpu/core/frameRetire.fixture.ts'

/** The mask's side, and the pixels the light reaches: all of them. */
const SIZE = 16
const RECT = [0, 0, SIZE, SIZE] as const
const LIGHT = {} as VsmProjectionLight

/** The kit's device and a per-light mask of two layers, `side` × `side`, as `ensureMask` makes one. */
function perLightMask(side = SIZE, f = fakeDevice()) {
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

/** A set's denoise (`held`) that filtered a light's layer of a `side` × `side` mask, all of it, on
 *  the kit's device `f` once its kernels compiled; what it has made so far (`made`). */
async function filteredLayer(side = SIZE, f = fakeDevice(), held: DenoiseHolder = {}) {
  const { mask } = perLightMask(side, f)
  const afterLayer = perLightAfterLayer(f.device, held, mask, denoise(2), [])!
  const filter = () =>
    afterLayer(f.device.createCommandEncoder(), LIGHT, mask.layers[1], [0, 0, side, side])
  filter()
  await pipelinesSettled(f.device)
  filter()
  /** What it has made so far, the kit's stand-ins read as the device's resources. */
  const made = () => {
    const all = [...f.buffers, ...f.textures] as unknown as (GPUBuffer | GPUTexture)[]
    return all.filter(({ label }) => label?.startsWith(VSM_DENOISE_PASS))
  }
  return { f, held, made }
}

// What the denoise made for the shadow set it filters the masks of is the set's (`EngineVsm.denoise`), given back with it as
// the set's other passes give theirs (`releaseVsmDenoise` in `destroyEngineVsm`): a session's close leaves none of it. Retired,
// as a resize retires the images it replaces: a frame that holds its submit for its slot still names them.
test('what the denoise made for its set — its ring, its tile buffers, its scratch images — is given back with the set, each once, past the frame holding its submit', async () => {
  const { f, held, made } = await filteredLayer()
  const all = made()
  assert.equal(all.length, 8, 'the ring, the five tile buffers and the two scratch images')
  const holding = opened(f.device)
  releaseVsmDenoise(held)
  assert.equal(held.denoise, undefined, 'the set holds none')
  const times = (resource: object) => f.destroyed.filter((gone) => gone === resource).length
  destroyRetired(f.device)
  assert.deepEqual(all.map(times), Array(8).fill(0), 'the frame holding its submit names them')
  destroyRetired(f.device, holding)
  assert.deepEqual(all.map(times), Array(8).fill(1), 'its submit gone, each destroyed once')
})

// The bytes the denoise holds are the shadows' (`engineVsmBytes`, `shadowHeldBytes`), and a larger frame asks what making them
// again there adds (`denoiseGrowth`, read by `vsmAskedBytes`): one count of what it makes, its images at the mask's size, its
// tile lists past the 1024 tiles they start at (33 × 33 at 264 pixels a side).
test('the denoise holds what it made, the set counts it, and a larger frame asks what filtering there adds, to the byte', async () => {
  const { f, held, made } = await filteredLayer()
  const before = denoiseHeldBytes(held)
  assert.equal(before, madeBytesOf(made()), 'what it made, as the ledger counts it')
  const set = { res: { bytes: 0 }, denoise: held.denoise } as unknown as EngineVsm
  assert.equal(engineVsmBytes(set), before, "the set's count reads it")
  assert.equal(denoiseGrowth(held, SIZE, SIZE, SIZE, SIZE), 0, 'at its own size, nothing')
  const LARGE = 264
  const asked = denoiseGrowth(held, LARGE, LARGE, LARGE, LARGE)
  await filteredLayer(LARGE, f, held)
  assert.ok(asked > 0)
  assert.equal(denoiseHeldBytes(held) - before, asked, 'what filtering there added')
})
