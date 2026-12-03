// The bloom's shaders as shipped, run in doubles: the setup, the composite, the convolution's input and the image added to a blur.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BLUR_EDGES, GAUSSIAN_WGSL } from '../../../post/filters/gaussianWgsl.ts'
import { BLOOM_COMPOSITE_WGSL, BLOOM_SETUP_WGSL } from './bloomWgsl.ts'
import { CONVOLUTION_INPUT_WGSL } from './convolution/inputWgsl.ts'
import { fftShader } from './convolution/fftWgsl.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { fragment } from './bloomFilter.fixture.ts'

/** The bloom's setup of one pixel `c` of the half-size image, the local exposure's `gain` known,
 *  run as the shipped text, in doubles. */
function setup(c: number[], threshold: number, layers: number, exposure: number, gain = 3) {
  const scope = {
    halfImage: 'image',
    halfReader: 'reader',
    setup: { outTexel: [1 / 8, 1 / 4], threshold, layers },
    finish: { look: [0.4, exposure, layers, 0] },
    textureSampleLevel: () => c,
    lightLog: () => 0,
    localGain: (_: number, uv: number[]) => (uv[0] === 2 / 8 && uv[1] === 1 / 4 ? gain : NaN),
  }
  return fragment(BLOOM_SETUP_WGSL, 'bloomSetup', scope)
}

test('the setup applies the local exposure read at the pixel’s corner, then the threshold, and leaves no alpha', () => {
  const pixel = [1, 2, 4, 0.5]
  assert.deepEqual(
    setup(pixel, -1, 0, 0.5),
    [1, 2, 4, 0],
    'no layers, no threshold: the colour as it is, no alpha',
  )
  // The gain multiplies the colour.
  assert.deepEqual(setup(pixel, -1, 1, 0.5), [3, 6, 12, 0])
  // Past the threshold the pixel counts by how far its exposed luminance — the working-space
  // luminance, times the exposure — clears it, over two.
  const luminance = 0.2126390059 + 2 * 0.7151686788 + 4 * 0.0721923154
  const amount = Math.min(Math.max((luminance * 0.5 - 0.5) * 0.5, 0), 1)
  const out = setup(pixel, 0.5, 0, 0.5)
  pixel.slice(0, 3).forEach((value, i) => assert.ok(Math.abs(out[i] - value * amount) < 1e-9))
  assert.equal(out[3], 0)
  assert.deepEqual(setup(pixel, 100, 0, 0.5), [0, 0, 0, 0], 'a pixel under it glows none')
})

test('the composite adds the glow to the pixel’s light and keeps its alpha', () => {
  const composite = (look: object) =>
    fragment(BLOOM_COMPOSITE_WGSL, 'composite', {
      scene: 'scene',
      glow: 'glow',
      reader: 'reader',
      dirtImage: 'dirt',
      look,
      textureDimensions: () => [8, 4],
      textureLoad: () => [1, 2, 3, 0.75],
      textureSampleLevel: (image: string, _: string, uv: number[]) =>
        image === 'dirt' ? [0.5, 0.25, 1, 1] : [uv[0], uv[1], 0.5, 0.5],
    })
  const none = { keep: [0, 0, 0, 0], dirt: [0, 0, 0, 0], lens: [0, 0, 1, 1] }
  assert.deepEqual(composite(none), [1 + 2.5 / 8, 2 + 1.5 / 4, 3.5, 0.75], 'the pixel’s alpha')
  // The glow times the dirt the mask shows, the image times what the glow left it.
  const dirty = composite({ ...none, dirt: [2, 2, 2, 1] })
  assert.deepEqual(dirty, [1 + (2.5 / 8) * 2, 2 + (1.5 / 4) * 1.5, 3 + 0.5 * 3, 0.75])
  assert.deepEqual(composite({ ...none, keep: [0.5, 0.25, 1, 1] }), [
    0.5 + 2.5 / 8,
    0.5 + 1.5 / 4,
    3.5,
    0.75,
  ])
})

test('the convolution’s input applies the local exposure; its first pass boosts what is bright', () => {
  const read = (c: number[], layers = 0) =>
    fragment(CONVOLUTION_INPUT_WGSL, 'convolutionInput', {
      image: 'image',
      reader: 'reader',
      input: { outTexel: [1 / 8, 1 / 4], layers },
      finish: { look: [0, 1, 1, 0] },
      textureSampleLevel: () => c,
      lightLog: () => 0,
      localGain: () => 2,
    })
  assert.deepEqual(read([1, 2, 4, 1]), [1, 2, 4, 1], 'no layers: the pixel as it is')
  assert.deepEqual(read([1, 2, 4, 1], 1), [2, 4, 8, 1], 'the local exposure multiplies the colour')
  const load = (c: number[], { exposure = 1, boost = 1 } = {}) =>
    shaderRun<{ loaded: (at: number[]) => number[] }>(fftShader(256), ['loaded'], {
      fft: { mode: [0, boost, 0, 0], lift: [7, 15000, 15, exposure] },
      source: 'source',
      textureLoad: () => c,
    }).loaded([0, 0])
  const near = (c: number[], v: number, o = {}) => assert.ok(Math.abs(load(c, o)[0] - v) < 0.01)
  assert.deepEqual(load([3, 3, 3, 1]), [3, 3, 3, 1]) // under 7 in exposed luminance: as it is
  near([20, 20, 20, 1], 202) // 15 × (20 − 7) + 7
  near([20, 20, 20, 1], 104, { exposure: 0.5 }) // 10 exposed → 52, the colour scaled by 5.2
  near([1e4, 1e4, 1e4, 1], 15000) // held to the most
  assert.deepEqual(load([20, 20, 20, 1], { boost: 0 }), [20, 20, 20, 1]) // a max under the min: off
  assert.deepEqual(load([-1, NaN, 2, NaN]), [0, 0, 2, 0]) // no negative light, no number that is none
  // A transform's module is made for its line: 4 values a thread holds, and the factors by its stride.
  assert.ok(fftShader(1024).includes('const MAX_LINE=1024u;'))
  assert.ok(fftShader(256).includes('const MAX_LINE=256u;') && fftShader(256) !== fftShader(1024))
})

test('the image added to a blur fades within half a texel of its edge where the edge is zero, as a border colour of zero does, and is read plain otherwise', () => {
  const added = (edge: keyof typeof BLUR_EDGES, u: number) => {
    const { addedTexel } = shaderRun<{ addedTexel: (uv: number[]) => number[] }>(
      GAUSSIAN_WGSL,
      ['addedTexel'],
      {
        blur: { edge: BLUR_EDGES[edge] },
        extra: 'extra',
        reader: 'reader',
        textureDimensions: () => [10, 10],
        textureSampleLevel: () => [1, 1, 1, 1],
      },
    )
    return addedTexel([u, 0.5])[0]
  }
  // At the edge a bilinear read is half the edge texel and half the zero beyond; half a texel inside it is the texel; the other axis is mid-image.
  assert.ok(Math.abs(added('zero', 0) - 0.5) < 1e-9)
  assert.ok(Math.abs(added('zero', 0.025) - 0.75) < 1e-9)
  assert.equal(added('zero', 0.05), 1)
  assert.equal(added('zero', 1), 0.5)
  assert.equal(added('clamp', 0), 1)
})
