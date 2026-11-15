// A lit composition finishes the image — its local exposure, the bloom's glow, its vignette —
// through pipelines compiled off the frame at the first that asks; handed the group that carries
// them, it binds it as group 1. A program that finishes nothing, the unlit view's, has none. A lit
// composition reads the baked tone table, after the share it reads (`compositions.tone.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCompositions } from './compositions.ts'
import { pipelinesSettled } from './compileLedger.ts'
import { CONTRACT_COMPOSITIONS, UNLIT_COMPOSITIONS } from './shaders.ts'
import { lobelessLighting } from './recorder.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commandArgs } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import type { ExposureValues } from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import { finishScope } from '../../post/finish/finishScope.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'

test('the finishing compositions compile off the frame at the first that asks, for every input', async () => {
  const { device, renderPipelines } = fakeDevice()
  const compositions = await createCompositions(device, CONTRACT_COMPOSITIONS, 'LIT')
  const compiled = renderPipelines.length,
    failures: unknown[] = []
  // Asked before they are compiled, the frame composes plain: never a throw, which stops the loop.
  assert.equal(
    compositions.pipeline('asIs', true, 'draw'),
    compositions.pipeline('asIs', false, 'draw'),
  )
  assert.equal(compositions.finishes(true), false, 'not yet')
  assert.equal(
    compositions.composesFinish((...failure) => failures.push(failure)),
    false,
    'compiling',
  )
  await new Promise((resolve) => setTimeout(resolve))
  // Two inputs since a debug view's as-is pixels are read from the surfaces whatever the image (a
  // still and an accumulated input read a share each).
  assert.equal(renderPipelines.length, compiled + 4, 'two inputs, capture and present')
  assert.equal(
    compositions.composesFinish((...failure) => failures.push(failure)),
    true,
  )
  for (const input of ['asIs', 'flagless'] as const) {
    const draw = compositions.pipeline(input, true, 'draw'),
      present = compositions.pipeline(input, true, 'present')
    // The fake device's pipeline is the descriptor it was made from.
    const made = draw as unknown as GPURenderPipelineDescriptor
    assert.match(made.fragment!.module.label!, /^LIT_COMPOSE_FINISH_/)
    assert.equal(
      compositions.pipeline(input, false, 'draw') === draw,
      false,
      'a pipeline of its own',
    )
    assert.ok(present)
    // The finishing's group is group 1 of both, the image's group 0.
    const groups = (pipeline: unknown) => [
      ...(pipeline as GPURenderPipelineDescriptor & { layout: GPUPipelineLayoutDescriptor }).layout
        .bindGroupLayouts,
    ]
    assert.equal(groups(draw).length, 2)
    assert.equal(groups(present).length, 2)
  }
  assert.deepEqual(failures, [])
})

test('a frame whose tests answer false composes, once they are compiled, with pipelines that drop them; meanwhile with those of every test', async () => {
  const { device } = fakeDevice()
  const compositions = await createCompositions(device, CONTRACT_COMPOSITIONS, 'LIT')
  compositions.composesFinish(() => assert.fail('compiles'))
  await new Promise((resolve) => setTimeout(resolve))
  const every = compositions.pipeline('flagless', true, 'draw')
  // The first frame that could drop them composes with every test, and starts the compile.
  assert.equal(compositions.pipeline('flagless', true, 'draw', false, false), every)
  await pipelinesSettled(device)
  const dropping = compositions.pipeline('flagless', true, 'draw', false, false)
  assert.notEqual(dropping, every)
  const fragment = (made: unknown) => (made as GPURenderPipelineDescriptor).fragment!
  // The lit program's sharpening is kept unless the frame says its strength is 0.
  assert.deepEqual(fragment(dropping).constants, { UPSCALES: 0, FRINGES: 0, SHARPENS: 1 })
  assert.equal(fragment(dropping).module, fragment(every).module, 'the module of every test')
  assert.equal(fragment(every).constants, undefined)
  // A frame that keeps every test, or a plain one drawn below the display, is composed by its own.
  assert.equal(compositions.pipeline('flagless', true, 'draw', true, true), every)
  assert.equal(compositions.pipeline('flagless', true, 'draw', true, true, true), every)
  const plainEvery = compositions.pipeline('flagless', false, 'draw')
  assert.equal(compositions.pipeline('flagless', false, 'draw', true, false), plainEvery)
  // A plain program drops the source's test and the sharpening's: it declares no fringe.
  compositions.pipeline('flagless', false, 'draw', false, false, false)
  await pipelinesSettled(device)
  const plain = compositions.pipeline('flagless', false, 'draw', false, false, false)
  assert.deepEqual(fragment(plain).constants, { UPSCALES: 0, SHARPENS: 0 })
})

// The lit chain's sharpening at a strength of 0 — the default (`DEFAULT_SHARPNESS`) — is a branch
// no pixel takes: the pipeline told so compiles none of it; at the display's size and with no
// fringe it is the image's own, every test dropped. An unlit program declares no sharpening: it
// keeps its pipelines whatever the frame answers, and is never handed the constant.
test('a frame that does not sharpen composes with the pipeline that drops the sharpening, a lit one alone', async () => {
  const { device } = fakeDevice()
  const lit = await createCompositions(device, CONTRACT_COMPOSITIONS, 'LIT')
  lit.composesFinish(() => assert.fail('compiles'))
  await new Promise((resolve) => setTimeout(resolve))
  const fragment = (made: unknown) => (made as GPURenderPipelineDescriptor).fragment!
  const every = lit.pipeline('flagless', true, 'present')
  assert.equal(lit.pipeline('flagless', true, 'present', true, true, false), every, 'compiling')
  assert.equal(lit.canvas('flagless', true, false, false, false), undefined, 'compiling')
  await pipelinesSettled(device)
  const unsharpened = lit.pipeline('flagless', true, 'present', true, true, false)
  assert.notEqual(unsharpened, every)
  assert.deepEqual(fragment(unsharpened).constants, { UPSCALES: 1, FRINGES: 1, SHARPENS: 0 })
  const canvas = lit.canvas('flagless', true, false, false, false)
  assert.deepEqual(fragment(canvas).constants, { UPSCALES: 0, FRINGES: 0, SHARPENS: 0 })
  lit.canvas('flagless', true, false, false, true)
  await pipelinesSettled(device)
  const sharpened = lit.canvas('flagless', true, false, false, true)
  assert.notEqual(sharpened, canvas, 'a pipeline of its own')
  assert.deepEqual(fragment(sharpened).constants, { UPSCALES: 0, FRINGES: 0, SHARPENS: 1 })
  // An unlit program keeps its own pipelines, and drops the source's test with no other constant.
  const unlit = await createCompositions(device, UNLIT_COMPOSITIONS, 'UNLIT')
  const plain = unlit.pipeline('flagless', false, 'draw')
  assert.equal(unlit.pipeline('flagless', false, 'draw', true, true, false), plain)
  unlit.pipeline('flagless', false, 'draw', false, true, false)
  await pipelinesSettled(device)
  assert.equal(unlit.pipeline('flagless', false, 'draw', true, true, false), plain, 'compiled')
  assert.deepEqual(
    fragment(unlit.pipeline('flagless', false, 'draw', false, true, false)).constants,
    { UPSCALES: 0 },
  )
})

test('the canvas alone has none until a pipeline lands, then the one that drops the tests the frame answers false', async () => {
  const { device } = fakeDevice()
  const compositions = await createCompositions(device, CONTRACT_COMPOSITIONS, 'LIT')
  compositions.composesFinish(() => assert.fail('compiles'))
  await new Promise((resolve) => setTimeout(resolve))
  assert.equal(compositions.canvas('asIs', true, false, false), undefined)
  await pipelinesSettled(device)
  const canvas = compositions.canvas('asIs', true, false, false)
  const fragment = (canvas as unknown as GPURenderPipelineDescriptor).fragment!
  assert.deepEqual(fragment.constants, { UPSCALES: 0, FRINGES: 0, SHARPENS: 1 })
  assert.equal([...fragment.targets].length, 1, 'the canvas alone')
})

// The frame tells the pipeline the answers of its uniforms' tests in JavaScript: the words those
// read and the tests the shader makes of them must stay one test (`writeSource`, `fringeOn`,
// `sharpens`, the last pinned on the word in `view.test.ts`).
test('the tests a pipeline drops are the shader’s own: the source at the display’s size, the fringe’s word, the sharpening’s strength', () => {
  const finishing = CONTRACT_COMPOSITIONS.finish.flagless
  assert.match(finishing, /fn fringeActive\(\)->bool\{return finish\.fringe\.w!=0\.0;\}/)
  assert.match(finishing, /if\(!FRINGES\|\|!fringeActive\(\)\)\{return sourceValue\(at\);\}/)
  for (const code of [finishing, CONTRACT_COMPOSITIONS.plain.flagless]) {
    assert.match(
      code,
      /if\(!UPSCALES\|\|all\(view\.source\.xy==vec2f\(1\.0\)\)\)\{return textureLoad\(hdr,vec2i\(at\),0\);\}/,
    )
    // The strength is the viewport's fourth word, and the sharpening the one path past this test.
    assert.match(code, /let strength=view\.viewport\.w;/)
    assert.match(
      code,
      /if\(!SHARPENS\|\|strength==0\.0\|\|view\.viewport\.z!=0\.0\)\{return composeAt\(at,value,gain\);\}/,
    )
    assert.equal(code.match(/composeAt\(at,/g)?.length, 2, 'the test, and the sharpened pixel')
  }
  assert.doesNotMatch(UNLIT_COMPOSITIONS.plain.flagless, /SHARPENS/, 'an unlit one has none')
})

test('a program that finishes nothing never composes it, whatever it is asked', async () => {
  const { device, renderPipelines } = fakeDevice()
  const compositions = await createCompositions(device, UNLIT_COMPOSITIONS, 'UNLIT')
  const compiled = renderPipelines.length
  assert.equal(
    compositions.composesFinish(() => assert.fail('nothing to compile')),
    false,
  )
  await new Promise((resolve) => setTimeout(resolve))
  assert.equal(renderPipelines.length, compiled)
  assert.equal(compositions.finishes(true), false)
  assert.equal(
    compositions.pipeline('flagless', true, 'draw'),
    compositions.pipeline('flagless', false, 'draw'),
    'plain',
  )
})

test('a composition handed the finishing’s group binds it as group 1, one handed none binds one group', async () => {
  const { gpu, lighting } = await lobelessLighting()
  const view = () => ({}) as GPUTextureView
  const image = { color: view() },
    finish = {} as GPUBindGroup,
    failures: unknown[] = []
  // Handed it before the finishing's pipelines are compiled: composed plain, the group left out.
  gpu.passes.length = 0
  lighting.compose(gpu.device.createCommandEncoder(), view(), [0, 0, 0, 1], undefined, {
    ...image,
    finish,
  })
  const [early] = gpu.passes
  const earlyPipeline = commandArgs(early.commands, 'setPipeline')[0][0]
  assert.match(
    (earlyPipeline as GPURenderPipelineDescriptor).fragment!.module.label!,
    /_COMPOSE_ASIS$/,
  )
  assert.equal(commandArgs(early.commands, 'setBindGroup').length, 1, 'no finishing, one group')
  lighting.composesFinish((...failure) => failures.push(failure))
  await new Promise((resolve) => setTimeout(resolve))
  assert.equal(
    lighting.composesFinish((...failure) => failures.push(failure)),
    true,
  )
  const encoder = gpu.device.createCommandEncoder()
  gpu.passes.length = 0
  lighting.compose(encoder, view(), [0, 0, 0, 1], undefined, { ...image, finish })
  lighting.compose(encoder, view(), [0, 0, 0, 1], undefined, image)
  const passes = gpu.passes.map(({ commands }) => ({
    pipeline: commandArgs(commands, 'setPipeline')[0][0] as GPURenderPipelineDescriptor,
    groups: commandArgs(commands, 'setBindGroup'),
  }))
  // The as-is input: one for every image, the accumulated one gone with its share.
  assert.match(passes[0].pipeline.fragment!.module.label!, /_COMPOSE_FINISH_ASIS$/)
  assert.match(passes[1].pipeline.fragment!.module.label!, /_COMPOSE_ASIS$/)
  assert.deepEqual(passes[0].groups[1], [1, finish])
  assert.equal(passes[1].groups.length, 1, 'no finishing, no second group')
  assert.equal(passes[0].groups[0][1], passes[1].groups[0][1], 'one group per image read')
  assert.deepEqual(failures, [])
  lighting.dispose()
})

const smoothstep = (low: number, high: number, x: number) => {
  const t = Math.min(Math.max((x - low) / (high - low), 0), 1)
  return t * t * (3 - 2 * t)
}
/** The multiplier the local exposure gives a pixel, from the layers' definition: the base's
 *  distance to middle grey past its threshold scaled by the contrast, the detail by its strength. */
function layered(
  logExposed: number,
  base: number,
  grey: number,
  s: ExposureValues,
  thresholds = true,
) {
  let centred = base - grey
  const high = centred > 0,
    contrast = high ? s.localExposureHighlightContrast : s.localExposureShadowContrast
  const threshold = high ? s.localExposureHighlightThreshold : s.localExposureShadowThreshold
  const strength = high
    ? s.localExposureHighlightThresholdStrength
    : s.localExposureShadowThresholdStrength
  const kept = high ? Math.max(0, centred - threshold) : Math.min(0, centred + threshold)
  const t = smoothstep(threshold, threshold + 1 / (1 - strength), Math.abs(centred))
  const shift = thresholds ? (centred - kept) * (1 - t) : 0
  centred -= shift
  const detail = (logExposed - base) * s.localExposureDetailStrength
  return 2 ** (grey + shift + centred * contrast + detail - logExposed)
}

test('the local exposure moves a pixel by its layers, as their definition says, the thresholds too', () => {
  const grid = { cell: [0, 0] }
  const run = (options: Partial<ExposureValues>, exposure: number) => {
    const { finish, settings } = finishScope(options)
    finish.look[1] = exposure
    const scope = {
      finish,
      grid: 'grid',
      blurredLog: 'blurred',
      finishSampler: 'sampler',
      textureSampleLevel: (texture: string) =>
        texture === 'grid' ? [...grid.cell, 0, 0] : [-1.5, 0, 0, 0],
    }
    const fns = shaderRun<{
      localGain: (logLight: number, uv: number[]) => number
      baseLog: (logLight: number, uv: number[]) => number
    }>(CONTRACT_COMPOSITIONS.finish.flagless, ['localGain', 'baseLog'], scope)
    return { ...fns, settings, grey: finish.base[0] }
  }
  // The grey is 0.18 × 2² (the exposure's bias, 1, plus the local one, 0 — the unit of two).
  const exposure = 0.5
  const scaled = { localExposureHighlightContrast: 0.8, localExposureShadowContrast: 0.8 }
  for (const options of [
    scaled,
    { localExposureHighlightThreshold: 0.5, localExposureHighlightThresholdStrength: 0.5 },
    { localExposureShadowThreshold: 1, localExposureShadowThresholdStrength: 0 },
    { localExposureDetailStrength: 0.25, localExposureBlurBlend: 0 },
    { localExposureBlurBlend: 1, localExposureMiddleGreyBias: -1 },
  ] as Partial<ExposureValues>[]) {
    const { localGain, baseLog, settings, grey } = run({ ...scaled, ...options }, exposure)
    const expectedGrey = Math.log2(0.18 * 2 * 2 ** settings.localExposureMiddleGreyBias)
    assert.ok(Math.abs(grey - expectedGrey) < 1e-6)
    for (const bilateral of [-6, -2, -0.5, 1, 3]) {
      // A cell holding pixels (weight 64): its ratio is the bilateral log luminance.
      grid.cell = [bilateral * 64, 64]
      for (const light of [-7, -3, -1, 0.5, 2, 5]) {
        const logExposed = light + Math.log2(exposure)
        const blend = settings.localExposureBlurBlend
        const base = bilateral * (1 - blend) + -1.5 * blend + Math.log2(exposure)
        assert.ok(Math.abs(baseLog(light, [0.3, 0.6]) - base) < 1e-6, 'the base layer')
        const expected = layered(logExposed, base, grey, settings)
        const gain = localGain(light, [0.3, 0.6])
        assert.ok(Math.abs(gain - expected) < 1e-6 * Math.max(1, expected), `${bilateral} ${light}`)
      }
    }
    // A cell with no pixel in it: the blurred luminance alone is the base layer.
    grid.cell = [0, 0]
    assert.ok(Math.abs(baseLog(1, [0.5, 0.5]) - (-1.5 + Math.log2(exposure))) < 1e-9)
  }
})

test('the local exposure pulls toward the grey the exposure buffer holds, the compensation curve in it', () => {
  const run = (grey: number | undefined) => {
    // The word the GPU copies from the exposure buffer; the fixture's is the grey of the bias.
    const { finish, settings } = finishScope(
      { localExposureHighlightContrast: 0.8, localExposureShadowContrast: 0.8 },
      {},
      grey,
    )
    finish.look[1] = 0.5
    const scope = {
      finish,
      grid: 'grid',
      blurredLog: 'blurred',
      finishSampler: 'sampler',
      textureSampleLevel: (texture: string) =>
        texture === 'grid' ? [0, 0, 0, 0] : [-1.5, 0, 0, 0],
    }
    const { localGain } = shaderRun<{ localGain: (logLight: number, uv: number[]) => number }>(
      CONTRACT_COMPOSITIONS.finish.flagless,
      ['localGain'],
      scope,
    )
    return { gain: localGain(2, [0.3, 0.6]), word: finish.base[0], settings }
  }
  const plain = run(undefined)
  // A compensation curve that lifts the middle grey by a stop and a half over the bias's two.
  const lifted = Math.log2(0.18 * 2 ** 3.5)
  const withCurve = run(lifted)
  assert.ok(Math.abs(plain.word - Math.log2(0.18 * 2)) < 1e-6, 'the bias alone')
  // The base layer is the blurred luminance alone (an empty grid), so the gain is the layers' own
  // definition at the grey the word holds, and no other source moves it.
  const base = -1.5 + Math.log2(0.5)
  const logExposed = 2 + Math.log2(0.5)
  assert.ok(Math.abs(plain.gain - layered(logExposed, base, plain.word, plain.settings)) < 1e-6)
  const expected = layered(logExposed, base, lifted, withCurve.settings)
  assert.ok(Math.abs(withCurve.gain - expected) < 1e-6 * Math.max(1, expected))
  assert.ok(Math.abs(withCurve.gain - plain.gain) > 1e-3, 'the curve moves the gain')
})
