// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  resolveSettingsStamped,
  trackSettings,
} from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import {
  SHADOW_RULES,
  type ShadowValues,
} from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { projectionDenoise, projectionImage } from './projectionImage.ts'
import { denoiseIterationsOf } from './pagedShadowProject.ts'

// A projected image's denoise passes are written in place into its record of them
// (`denoiseIterationsOf`), and its denoise, where a kind of light has passes, into the one record
// every image writes (`projectionDenoise`) — where each projected image made the passes' record, and
// each that denoises, the default, the denoise and its view. Measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object
// made an image weighs sixteen bytes at least.

test('a projected image’s denoise passes and its denoise are written into the records it holds, allocating nothing', () => {
  // Rays for both kinds of light: the suns' and the local lights' default passes.
  const context = trackSettings({ shadowRayCountDirectional: 2, shadowRayCountLocal: 2 })
  // The settings the plan reads (`planMapSettings`), as the set's state holds them.
  const shadows = resolveSettingsStamped(SHADOW_RULES, context, {} as ShadowValues)
  const frame = {
    device: {},
    pagedShadow: { state: { maps: { shadows } } },
  } as unknown as Parameters<typeof denoiseIterationsOf>[0]
  const image = projectionImage
  const camera = { view: new Float64Array(16), projection: new Float64Array(16) }
  image.context = { camera, width: 640, height: 360 } as never
  image.source = { depth: {}, normalRough: {} } as never
  denoiseIterationsOf(frame, image)
  const denoise = projectionDenoise(image)
  const { iterations } = image
  assert.deepEqual([iterations.suns, iterations.locals], [1, 2], 'the default passes of each kind')
  assert.deepEqual(
    [denoise?.view.view, denoise?.view.width, denoise?.view.depth, denoise?.iterations],
    [camera.view, 640, image.source.depth, iterations],
    'over the context’s camera and size and the source’s depth, with the image’s passes',
  )
  let other = 0
  const bytes = grown(() => {
    denoiseIterationsOf(frame, image)
    if (projectionDenoise(image) !== denoise || image.iterations !== iterations) other++
  }, [denoiseIterationsOf, projectionDenoise])
  assert.equal(other, 0, 'the same records at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
