// What a planar reflection holds of its mirrored view is committed with the encoder that wrote its image (`./held.ts`); its
// prefilter reads the layers the mirrored view composed — the transparents and the particles, which write no depth — at their
// scale, a neutral image where it composed none, so that a layer over the mirrored view's sky reaches the reflection
// (#1565). Mutants, each red: the layers not bound, bound though not composed this image, read at the image's scale, a sky
// sample counted by its depth alone, the composite dropping a pixel of light with no coverage, an image laid for a camera
// other than the one it was drawn from.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolvePlanarReflection } from '../../../../sdk-core/src/scene/planarReflection/contracts.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commitSubmitted, dropSubmitted } from '../../gpu/core/frameRetire.ts'
import { createPlanarGpu, drawnFor, encodePlanarPrefilter } from './held.ts'
import { planarPlane } from './mirror.ts'
import { PLANAR_COMPOSITE_CODE, PLANAR_PREFILTER_CODE, PLANAR_PREFILTER_LAYOUT } from './wgsl.ts'
import type { TranslucencyTargets } from '../../blend/translucency.ts'
import type { PlanarPipelines } from './pipelines.ts'

const setup = () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const gpu = device as unknown as GPUDevice
  const planar = createPlanarGpu(gpu)
  const reflection = resolvePlanarReflection({ id: 'lake' })
  const pipelines = {
    prefilter: { ready: true, get: () => ({}) },
    layouts: { prefilter: {} },
  } as unknown as PlanarPipelines
  const encode = (scale: number, translucency?: TranslucencyTargets) => {
    const encoder = gpu.createCommandEncoder()
    const projection = new Float64Array(16).fill(scale)
    encodePlanarPrefilter(
      gpu,
      encoder,
      pipelines,
      planar,
      reflection,
      planarPlane(reflection),
      { world: new Float64Array(16).fill(scale), projection, near: 0.1 },
      {} as GPUTextureView,
      {} as GPUTextureView,
      [8, 8],
      [10, 10],
      translucency,
    )
    return encoder
  }
  return { planar, encode }
}

test('a submitted encoder commits the image as drawn with the projection it was drawn with', () => {
  const { planar, encode } = setup()
  const encoder = encode(2)
  assert.equal(planar.drawn, false)
  assert.equal(planar.projection[0], 0)
  commitSubmitted(encoder)
  assert.equal(planar.drawn, true)
  assert.equal(planar.projection[0], 2)
})

test('a dropped encoder keeps the previous projection', () => {
  const { planar, encode } = setup()
  commitSubmitted(encode(2))
  dropSubmitted(encode(5))
  assert.equal(planar.projection[0], 2)
})

test('the prefilter reads the layers the mirrored view composed this image, at their scale, and a neutral image where it composed none', () => {
  const { planar, encode } = setup()
  const colorView = {} as GPUTextureView,
    lateView = {} as GPUTextureView
  // Drawn at 4 of the image's 8 pixels, in textures of 16, the lit image's target 10: a coordinate of it is multiplied by
  // 10 / 8 (the image in its target) times 4 / 16 (the layers in theirs), 10 / 8 / 4.
  const late = {
    colorView: lateView,
    phase: 'idle',
    composed: false,
    drawn: [8, 8],
    extent: [8, 8],
  }
  const composed = {
    colorView,
    phase: 'shown',
    composed: true,
    drawn: [4, 4],
    extent: [16, 16],
    late,
  }
  encode(1, composed as unknown as TranslucencyTargets)
  const bound = (binding: number) =>
    planar.prefilterEntries().find((one) => one.binding === binding)!.resource
  assert.equal(bound(4), colorView, 'the layers composed')
  assert.notEqual(bound(5), lateView, 'the late layers were not drawn this image')
  const at = PLANAR_PREFILTER_LAYOUT.at.layers
  assert.deepEqual(
    [...planar.prefilterBlock.words.f.subarray(at, at + 2)],
    [10 / 8 / 4, 10 / 8 / 4],
  )
  // Composed under the water at once, then forgotten (`phase` idle): still this image's.
  encode(1, { ...composed, phase: 'idle' } as unknown as TranslucencyTargets)
  assert.equal(bound(4), colorView, 'composed under the water: read all the same')
  encode(1, { ...composed, composed: false } as unknown as TranslucencyTargets)
  assert.notEqual(bound(4), colorView, 'none composed this image: the neutral image')
  assert.equal(bound(4), bound(5), 'one neutral image for both')
})

test('a sample of the mirrored view’s sky counts the layers over it, and the composite keeps light that covers nothing', () => {
  const prefilter = PLANAR_PREFILTER_CODE
  assert.match(
    prefilter,
    /if\(sampleZ<=0\.0\)\{color=planarLayers\(sampleUV\);\}/,
    'a sky sample reads the layers',
  )
  assert.match(prefilter, /if\(z<=0\.0\)\{let layers=planarLayers\(uv\)/, 'the unblurred one too')
  const composite = PLANAR_COMPOSITE_CODE
  assert.match(composite, /if\(result\.a<=0\.0&&all\(result\.rgb<=vec3f\(0\.0\)\)\)\{discard;\}/)
  // Premultiplied: the fades weigh the light as the coverage, never the coverage alone; the light put
  // under the main image's pre-exposure, as the target holds it.
  assert.match(
    composite,
    /return vec4f\(preExposed\(seen\.rgb\*k\),k\*seen\.a\);/,
    'the fades weigh both',
  )
})

test('an image is laid only for the mirrored camera it was drawn from: one of another camera lays nothing', () => {
  const { planar, encode } = setup()
  assert.equal(drawnFor(planar, new Float64Array(16)), false, 'none drawn yet')
  commitSubmitted(encode(2))
  assert.equal(drawnFor(planar, new Float64Array(16).fill(2)), true, 'drawn from it')
  // The camera moved, the mirrored view not drawn again: its image is of the camera before.
  assert.equal(
    drawnFor(planar, new Float64Array(16).fill(3)),
    false,
    'another camera: nothing laid',
  )
  dropSubmitted(encode(3))
  assert.equal(
    drawnFor(planar, new Float64Array(16).fill(3)),
    false,
    'an image not submitted is none',
  )
})
