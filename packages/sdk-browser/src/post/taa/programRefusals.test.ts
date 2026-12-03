// What the temporal pass does when a driver refuses a program of the device's features — the wave
// programs, the packed formats' — and the form of the LDR luma the device's features choose.
import test from 'node:test'
import assert from 'node:assert/strict'
import { taaInputs, taaShape, taaSlices } from './frame.fixture.ts'
import { NO_GATE } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { createTemporalAntialiasing } from './temporalAntialiasing.ts'
import { createVelocity } from './velocity.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { createShapeMemo } from './historyShape.ts'
import { TAA_LEVEL_KNOBS, type AnalysisStep, type AnalysisWork } from './levels.ts'
import { spatialAntiAliasingShader } from './spatialAntiAliasingWgsl.ts'
import { reprojectShader } from './reprojectWgsl.ts'
import { analysisBytesPerPixel } from './analysisTargets.ts'
import { createAnalysisLayouts } from './analysisLayouts.ts'
import { GUARANTEED_STORAGE_TEXTURES, type StorageForm } from './storageForms.ts'
import { grantSubgroups, refusePipelines, resolveLabelsOf } from './programVariants.fixture.ts'
import { commandArgs } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'

/** A device of subgroups whose driver refuses every pipeline of a wave program, made at once or off the thread. */
function refusingWaves() {
  const made = fakeDevice({ features: ['subgroups'] })
  grantSubgroups(made.device)
  refusePipelines(made.device, (d) => !!d.label?.includes('wave'))
  return made
}

/** Images encoded by `encode` until none asks a program it skips: the next one runs them. */
async function untilAsked(device: GPUDevice, encode: () => void) {
  for (let asked = true; asked;) {
    encode()
    const settled = pipelinesSettled(device)
    asked = !!settled
    await settled
  }
}

// A program a driver refuses must not take the pass with it: the wave programs refused, the plain
// ones run, and the pass is made all the same.
test('a device that refuses the wave programs runs the plain ones', async () => {
  const { device, computePasses } = refusingWaves()
  const temporal = await createTemporalAntialiasing(device, createVelocity(device))
  temporal.resize(taaShape(8, 4, 'high'), 8, 4, 2)
  const encode = () =>
    temporal.encode(device.createCommandEncoder(), taaInputs(), [8, 4], taaSlices())
  await untilAsked(device, encode)
  computePasses.length = 0
  encode()
  const updates = resolveLabelsOf(computePasses)
  assert.deepEqual(updates, ['TAA_UPDATE false false plain'])
  temporal.dispose()
})

/** The shading rejections an image of `work` binds on the grid of `step` of the device `made`, once
 *  the programs it asks have settled (`untilAsked`): each one's module and step; and whether the
 *  pass's chain runs whole. */
async function rejectionsBound(
  { device, computePasses }: ReturnType<typeof fakeDevice>,
  step: AnalysisStep,
  work: AnalysisWork,
) {
  const temporal = await createTemporalAntialiasing(device, createVelocity(device))
  const shape = taaShape(8, 4, 'high')
  temporal.resize(shape, 8, 4, step)
  const encode = () =>
    temporal.encode(
      device.createCommandEncoder(),
      taaInputs(),
      [8, 4],
      taaSlices(shape),
      false,
      work,
    )
  await untilAsked(device, encode)
  const ready = temporal.ready(NO_GATE, taaInputs(), taaSlices(shape), work, false)
  computePasses.length = 0
  encode()
  const rejections = computePasses.flatMap(({ commands }) =>
    commandArgs(commands, 'setPipeline')
      .map(([pipeline]) => pipeline as { constants?: { STEP?: number }; module: { label: string } })
      .filter(({ module }) => module.label.startsWith('TAA_REJECT_SHADING'))
      .map(({ module, constants }) => `${module.label} ${constants?.STEP ?? 2}`),
  )
  temporal.dispose()
  return { ready, rejections }
}

// The same on the render texels (the step 1, `fine`): its wave pipeline refused, the shading
// rejection runs the plain one, the pass's chain whole — it never stops waiting for the one refused.
test('on the render texels too, a refused wave rejection runs the plain one', async () => {
  const { ready, rejections } = await rejectionsBound(
    refusingWaves(),
    1,
    TAA_LEVEL_KNOBS.high.thinWork,
  )
  assert.ok(ready, 'the chain runs')
  assert.deepEqual(rejections, ['TAA_REJECT_SHADING 1'])
})

// A wave rejection in 16 bits the driver refuses runs the 16-bit one, the variant `LESSER` names for
// it, not the plain one: on the grid, whose family made with the pass leaves it out (`variants`),
// and on the render texels, whose pipeline is refused as an image asks it (`stagesOf`).
test('a refused wave rejection in 16 bits runs the 16-bit one, on the grid and on the render texels', async () => {
  for (const [step, work] of [
    [2, TAA_LEVEL_KNOBS.high.work],
    [1, TAA_LEVEL_KNOBS.high.thinWork],
  ] as const) {
    const made = fakeDevice({ features: ['subgroups', 'shader-f16'] })
    grantSubgroups(made.device)
    refusePipelines(made.device, (d) => !!d.label?.includes('_F16 wave'))
    const { rejections } = await rejectionsBound(made, step, work)
    assert.deepEqual(rejections, [`TAA_REJECT_SHADING_F16 ${step}`], `step ${step}`)
  }
})

// The same for the packed formats' programs: one the driver refuses leaves the core's formats, for
// the history, the update and the anti-aliaser's target alike.
test('a device that refuses the programs of the packed formats keeps the core’s formats', async () => {
  const { device, textures } = fakeDevice({ features: ['texture-formats-tier1'] })
  const create = device.createBindGroupLayout.bind(device)
  device.createBindGroupLayout = (descriptor) => {
    const stores = [...descriptor.entries].map((entry) => entry.storageTexture?.format)
    if (stores.includes('rg11b10ufloat')) throw new Error('refused')
    return create(descriptor)
  }
  const temporal = await createTemporalAntialiasing(device, createVelocity(device))
  const shape = createShapeMemo(device)(
    TAA_LEVEL_KNOBS.max,
    { frames: 2, interval: 31, packed: true },
    8,
    4,
  )
  assert.deepEqual(
    [shape.formats.color, shape.formats.validity, shape.formats.antiAlias],
    ['rgba16float', 'rgba8unorm', 'rgba8uint'],
  )
  temporal.resize(shape, 8, 4, 2)
  const formats = (name: string) =>
    textures
      .filter(({ label }) => label?.startsWith(`Trillion3D TAA ${name}`))
      .map(({ format }) => format)
  assert.deepEqual(
    [formats('history'), formats('validity'), formats('spatial')],
    [Array(4).fill('rgba16float'), Array(4).fill('rgba8unorm'), ['rgba8uint']],
  )
  temporal.dispose()
})

// The LDR luma is an r8unorm storage texture, a plain store a texel, where the device has
// `texture-formats-tier1`, whatever its limits and the packed setting; else the packed buffer of
// atomics. The programs, the layouts and the bytes follow the one choice.
test('the LDR luma is a texture where the device stores to it, a buffer else', () => {
  const shapeFor = (options: Parameters<typeof fakeDevice>[0], packed = true) =>
    createShapeMemo(fakeDevice(options).device)(
      TAA_LEVEL_KNOBS.max,
      { frames: 2, interval: 31, packed },
      8,
      4,
    )
  const tier1 = { features: ['texture-formats-tier1' as GPUFeatureName] }
  const texture = shapeFor(tier1)
  assert.equal(texture.formats.luma, 'texture', 'the four storage textures a stage is guaranteed')
  assert.deepEqual(
    [shapeFor(tier1, false).formats.color, shapeFor(tier1, false).formats.luma],
    ['rgba16float', 'texture'],
    'the luma follows the device, not the packed setting',
  )
  const buffer = shapeFor({})
  assert.equal(buffer.formats.luma, 'buffer', 'no tier 1')
  // The byte a texel of the analysis takes for it, in either form, where the level runs the anti-aliaser.
  for (const { field, formats } of [buffer, texture])
    assert.equal(
      analysisBytesPerPixel(field, true, formats) - analysisBytesPerPixel(field, false, formats),
      1,
    )
  // The programs: one plain store, no atomic; the anti-aliaser loads the texture.
  const writes = reprojectShader('rg11b10ufloat', 'texture')
  assert.match(writes, /var lumaOut:texture_storage_2d<r8unorm,write>/)
  assert.match(writes, /textureStore\(lumaOut,p,vec4f\(luma\/\(0\.5\+luma\),0\.0,0\.0,0\.0\)\)/)
  assert.match(writes, /^requires texture_formats_tier1;/)
  assert.doesNotMatch(writes, /atomic(And|Or)\(&lumaOut/)
  const reads = spatialAntiAliasingShader('rg8uint', false, 'texture')
  assert.match(reads, /var luma:texture_2d<f32>/)
  assert.match(reads, /textureLoad\(luma,q,0\)\.x/)
  assert.match(reprojectShader('rgba16float'), /var<storage,read_write> lumaOut:array<atomic<u32>>/)
})

// No pass of the analysis binds more storage textures than WebGPU guarantees a stage: the
// reprojection its word, its field and the LDR luma, the rejection its four histories and words,
// the anti-aliaser its target.
test('each pass of the analysis binds the guaranteed storage textures at most', () => {
  const stored = (luma: StorageForm) => {
    const { device } = fakeDevice({ features: ['texture-formats-tier1'] })
    const layouts = createAnalysisLayouts(device, {
      antiAlias: 'rg8uint',
      guide: 'rgb10a2unorm',
      measure: 'r8unorm',
      luma,
    })
    const count = (layout: GPUBindGroupLayout) =>
      [...(layout as unknown as GPUBindGroupLayoutDescriptor).entries].filter(
        (entry) => entry.storageTexture,
      ).length
    return [layouts.reproject, layouts.rejectShading, layouts.antiAlias].map(count)
  }
  assert.deepEqual(stored('texture'), [3, GUARANTEED_STORAGE_TEXTURES, 1])
  assert.deepEqual(stored('buffer'), [2, GUARANTEED_STORAGE_TEXTURES, 1])
})
