// A light's layer of the per-light mask (`shadowOnePassProjection` false) is filtered by the shadow mask
// denoise (`shadowDenoise`, on by default) once its shadow is complete — the tile pass, then the local
// lights' filter passes and the copy back, over the pixels the light reaches — before the contributors lay
// theirs (`perLightAfterLayer`, which `pagedShadowProject.ts` hands the path); with no local pass, or no mask, the
// denoise takes no layer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import {
  PAGED_SHADOW_DENOISE_PASS,
  PAGED_SHADOW_DENOISE_TILES_PASS,
} from '../../../../diagnostic/time/stage/passLabels.ts'
import { perLightAfterLayer, type MaskContributor } from './maskContributors.ts'
import {
  denoiseGrowth,
  denoiseHeldBytes,
  releaseDenoise,
  releasePagedShadowDenoise,
  type DenoiseKinds,
} from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { enginePagedShadowBytes } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowStats.ts'
import type { EnginePagedShadow } from './enginePagedShadow.ts'
import { denoiseIterationsOf } from './pagedShadowProject.ts'
import {
  resolveSettingsStamped,
  trackSettings,
} from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import {
  SHADOW_RULES,
  type ShadowValues,
} from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { madeBytesOf } from '../../../../gpu/core/textureBytes.ts'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { LIGHT, SIZE, denoise, filteredLayer, perLightMask } from './denoisedLayer.fixture.ts'

/** The pixels the light reaches: all of them. */
const RECT = [0, 0, SIZE, SIZE] as const
/** What a frame of the per-light path filters: each light's layer. */
const LAYERS: DenoiseKinds = { suns: undefined, sunLayers: 0, locals: 'light', penumbra: false }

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
    `compute ${PAGED_SHADOW_DENOISE_TILES_PASS}`,
    `compute ${PAGED_SHADOW_DENOISE_PASS}`,
    'contributor',
  ])
  const filters = f.dispatches.filter((dispatch) => dispatch.entryPoint === 'pagedShadowDenoise')
  assert.equal(filters.length, 3, 'the local lights’ two passes and the copy back into the layer')
})

test('no local pass, no denoise or no mask: the denoise takes no layer', () => {
  const { f, mask } = perLightMask()
  assert.equal(perLightAfterLayer(f.device, {}, mask, denoise(0), []), undefined, 'no local pass')
  assert.equal(perLightAfterLayer(f.device, {}, mask, undefined, []), undefined, 'no denoise')
  assert.equal(perLightAfterLayer(f.device, {}, undefined, denoise(2), []), undefined, 'no mask')
})

// What the denoise made for the shadow set it filters the masks of is the set's (`EnginePagedShadow.denoise`), destroyed with the set's
// other members when its retirement runs (`releasePagedShadowDenoise` in `destroyEnginePagedShadow`, `enginePagedShadowRelease.test.ts`): a session's
// close leaves none of it.
test('what the denoise made for its set — its ring, its tile buffers, its scratch images — is destroyed with the set, each once', async () => {
  const { f, held, made } = await filteredLayer()
  const all = made()
  assert.equal(all.length, 8, 'the ring, the five tile buffers and the two scratch images')
  releasePagedShadowDenoise(held)
  assert.equal(held.denoise, undefined, 'the set holds none')
  const times = (resource: object) => f.destroyed.filter((gone) => gone === resource).length
  assert.deepEqual(all.map(times), Array(8).fill(1), 'each destroyed once')
})

// One list of what the denoise holds (`membersOf`): what its bytes count is what its set's retirement destroys, the tile lists
// and images a release let go (`releaseDenoise`, retired already) in neither.
test('what the denoise counts is what its set’s retirement destroys, what a release let go in neither', async () => {
  const { f, held } = await filteredLayer()
  releaseDenoise(f.device, held)
  const counted = denoiseHeldBytes(held)
  const before = f.destroyed.length
  releasePagedShadowDenoise(held)
  const gone = f.destroyed.slice(before) as unknown as (GPUBuffer | GPUTexture)[]
  assert.equal(gone.length, 3, 'its ring, its arguments and its counter')
  assert.equal(madeBytesOf(gone), counted)
})

// The suns' disks are read over the tile lists alone: an image where no kind of light traces a ray any more keeps those, and lets the
// two images of the filter go.
test('an image without a filter pass lets the filter’s images go, and keeps the tile lists the suns’ disks are read over', async () => {
  const { f, held } = await filteredLayer()
  const { scratch, tiles } = held.denoise!
  const state = {
    maps: {
      shadows: resolveSettingsStamped(
        SHADOW_RULES,
        trackSettings({ shadowRayCountDirectional: 0, shadowRayCountLocal: 0 }),
        {} as ShadowValues,
      ),
    },
  }
  const pagedShadow = Object.assign(held, { state }) as unknown as EnginePagedShadow
  const image = { iterations: { suns: 0, locals: 0 }, penumbra: true }
  assert.equal(scratch.size, 1)
  denoiseIterationsOf({ device: f.device, pagedShadow }, image)
  assert.equal(scratch.size, 0, 'no image held')
  assert.equal(held.denoise!.tiles, tiles, 'the lists kept')
  denoiseIterationsOf({ device: f.device, pagedShadow }, { ...image, penumbra: false })
  assert.equal(held.denoise!.tiles!.capacity, 0, 'no disk read: no list either')
})

// The bytes the denoise holds are the shadows' (`enginePagedShadowBytes`, `shadowHeldBytes`), and a frame asks what filtering there
// adds (`denoiseGrowth`, read by `pagedShadowAskedBytes`): one count of what it makes — its first filter's ring, tile buffers and
// images where it holds nothing yet, then, at a larger frame, its images at the mask's size and its tile lists past the 1024
// tiles they start at (33 × 33 at 264 pixels a side).
test('the denoise holds what it made, the set counts it, and a frame asks what filtering there adds, its first filter’s too, to the byte', async () => {
  const f = fakeDevice()
  const { limits } = f.device
  const first = denoiseGrowth({}, limits, LAYERS, SIZE, SIZE)
  const { held, made } = await filteredLayer(SIZE, f)
  const before = denoiseHeldBytes(held)
  assert.equal(before, madeBytesOf(made()), 'what it made, as the ledger counts it')
  assert.equal(first, before, 'its first filter made what was asked of the budget')
  const set = { res: { bytes: 0 }, denoise: held.denoise } as unknown as EnginePagedShadow
  assert.equal(enginePagedShadowBytes(set), before, "the set's count reads it")
  assert.equal(denoiseGrowth(held, limits, LAYERS, SIZE, SIZE), 0, 'at its own size')
  const LARGE = 264
  const asked = denoiseGrowth(held, limits, LAYERS, LARGE, LARGE)
  await filteredLayer(LARGE, f, held)
  assert.ok(asked > 0)
  assert.equal(denoiseHeldBytes(held) - before, asked, 'what filtering there added')
})
