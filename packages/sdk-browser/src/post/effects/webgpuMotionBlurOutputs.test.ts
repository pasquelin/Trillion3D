// The motion blur's last pass: the half-size image it writes beside its own, and the layers drawn after it that it lays over its image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { blurring, input, loaded, wordsOf } from './webgpuEffects.fixture.ts'
import { MOTION_BLUR_PARAMS, MOTION_BLUR_PARAMS_BYTES } from './motionBlur/motionBlurLayout.ts'

// The filter stores the half-size image as it stores the blurred one, so the scene's chain draws
// none over it: the last blur of a chain writes it, its uniform says so, and the stage hands it over.
test('the last blur of a chain writes the half-size image beside its own, which the stage hands over', async () => {
  const uniformsOf = (gpu: Awaited<ReturnType<typeof loaded>>['gpu']) =>
    [
      ...new Set(
        gpu.writes
          .map(({ buffer }) => buffer)
          .filter(({ size }) => size === MOTION_BLUR_PARAMS_BYTES),
      ),
    ].map((buffer) => wordsOf(buffer)[MOTION_BLUR_PARAMS.at.outputs])
  const half = (gpu: Awaited<ReturnType<typeof loaded>>['gpu']) =>
    gpu.textures
      .filter(({ label }) => label?.match(/half \d$/))
      .map(({ label, format, width, height }) => [label!.slice(-6), format, width, height])
  const alone = await blurring({}, {})
  const wrote = alone.after.resolve(alone.encoder, alone.chain, input, alone.frame)
  assert.notEqual(wrote, input)
  assert.deepEqual(uniformsOf(alone.gpu), [1], 'written')
  assert.deepEqual(
    half(alone.gpu),
    [['half 0', 'rgba16float', 32, 16]],
    'half the image, a texel each four',
  )
  assert.ok(alone.after.half, 'handed over')
  Object.assign(alone.frame, { still: true })
  assert.equal(alone.after.resolve(alone.encoder, alone.chain, input, alone.frame), input)
  assert.equal(
    alone.after.half,
    undefined,
    'a still image is left as it is, with no half of its own',
  )
  // A chain of two: only the second blur writes it.
  const two = await blurring({}, {}, { amount: 0.2 })
  two.after.resolve(two.encoder, two.chain, input, two.frame)
  assert.deepEqual(uniformsOf(two.gpu), [0, 1])
  assert.ok(two.after.half)
  // A separable blur: the second pass leaves the image, the first writes none.
  const apart = await blurring({ motionBlurSeparable: true }, {})
  apart.after.resolve(apart.encoder, apart.chain, input, apart.frame)
  assert.deepEqual(uniformsOf(apart.gpu), [0, 1])
  // An image lying in textures larger than itself — drawn below the display's size — has no half
  // of its own: the half-size image is of the textures'.
  const below = await blurring({}, {})
  Object.assign(below.frame, { size: [32, 16] })
  below.after.resolve(below.encoder, below.chain, input, below.frame)
  assert.deepEqual(uniformsOf(below.gpu), [0])
  assert.equal(below.after.half, undefined)
  // The quality that has the chain draw it (`temporalDownsampleQuality: 'high'`): the blur writes none.
  const high = await blurring({}, {})
  Object.assign(high.frame, { halfBeside: false })
  high.after.resolve(high.encoder, high.chain, input, high.frame)
  assert.deepEqual(uniformsOf(high.gpu), [0])
  assert.equal(high.after.half, undefined)
})

// The layers drawn after the motion blur are laid over the image the last pass of the last blur writes
// (`MotionBlurParams.outputs.y`, with where they lie), the half-size image included; a still image draws
// no blur, so nothing was laid.
test('the last blur of a chain lays the layers drawn after it over its image, as it writes it', async () => {
  const lateOf = (gpu: Awaited<ReturnType<typeof blurring>>['gpu']) =>
    [
      ...new Set(
        gpu.writes
          .map(({ buffer }) => buffer)
          .filter(({ size }) => size === MOTION_BLUR_PARAMS_BYTES),
      ),
    ].map((buffer) => {
      const words = wordsOf(buffer)
      return [words[MOTION_BLUR_PARAMS.at.outputs + 1], words[MOTION_BLUR_PARAMS.at.layers]]
    })
  const layers = { group: {} as GPUBindGroup, extent: [64, 32] }
  const none = await blurring({}, {})
  none.after.resolve(none.encoder, none.chain, input, none.frame)
  assert.deepEqual(lateOf(none.gpu), [[0, 0]])
  assert.notEqual(none.frame.lateComposed, true)
  const alone = await blurring({}, {})
  Object.assign(alone.frame, { lateLayers: layers })
  alone.after.resolve(alone.encoder, alone.chain, input, alone.frame)
  assert.deepEqual(lateOf(alone.gpu), [[1, 1 / 64]], 'the layers lie in textures of 64 × 32')
  assert.equal(alone.frame.lateComposed, true)
  // Layers drawn smaller than the render grid are read bilinear at the pixel's place in the texels drawn.
  const smaller = await blurring({}, {})
  Object.assign(smaller.frame, {
    lateLayers: { ...layers, drawn: [smaller.frame.render[0] / 2, smaller.frame.render[1] / 2] },
  })
  smaller.after.resolve(smaller.encoder, smaller.chain, input, smaller.frame)
  assert.deepEqual(lateOf(smaller.gpu), [[1, 0.5 / 64]], 'half the grid over the textures')
  assert.equal(smaller.frame.lateComposed, true)
  const two = await blurring({}, {}, { amount: 0.2 })
  Object.assign(two.frame, { lateLayers: layers })
  two.after.resolve(two.encoder, two.chain, input, two.frame)
  assert.deepEqual(
    lateOf(two.gpu).map(([on]) => on),
    [0, 1],
    'only the second blur',
  )
  const apart = await blurring({ motionBlurSeparable: true }, {})
  Object.assign(apart.frame, { lateLayers: layers })
  apart.after.resolve(apart.encoder, apart.chain, input, apart.frame)
  assert.deepEqual(
    lateOf(apart.gpu).map(([on]) => on),
    [0, 1],
    'the pass that leaves the image',
  )
  const still = await blurring({}, {})
  Object.assign(still.frame, { lateLayers: layers, still: true })
  still.after.resolve(still.encoder, still.chain, input, still.frame)
  assert.notEqual(
    still.frame.lateComposed,
    true,
    'a still image draws no blur: left to the composition',
  )
})
