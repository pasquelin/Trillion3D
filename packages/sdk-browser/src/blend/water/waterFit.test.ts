// The single-layer water's passes fit the device they are granted. Each is counted before any layout is made (`waterDrawable`) and binds
// what it reads: the shading and the composite their part of the blend group (`waterBlendLayout`), of the reflection's and of the water's
// own (`waterGroupEntries`), the depth pass the volumes' table alone. Before, every pass bound the whole blend group past the reflection's
// and the whole water group: the shading 23 sampled textures in its fragment stage on WebGPU's 16, 29 on the engine's 26 — the device
// refused the layout, was lost, and the world never opened. And the shading draws every fragment the depth pass draws: both keep
// theirs by the water's one test (`waterKeeps`), pure water included.
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { limitOf, stageBindingCounts } from '../../../../../tests/kit/fakeDevice/limitRules.ts'
import { blendLayoutEntriesOf, blendLayoutsFor } from '../groupLayouts.ts'
import { blendShader } from '../shader.ts'
import { reachedFunctions } from '../../materials/texture/shaderRule.fixture.ts'
import {
  grantsTranslucentReflection,
  translucentReflectionLight,
} from '../../gpu/core/translucentReflection.ts'
import { reflectionForwardEntries } from '../../lighting/reflections/reflectionPipelines.ts'
import { createWaterPipelines, waterDrawable, waterGroupEntries } from './waterPipelines.ts'
import { waterBlendEntries } from './waterBlendGroups.ts'
import { waterWgsl } from './waterStageWgsl.ts'

/** The devices the water is made on: WebGPU's guarantee, the engine's former ask, a desktop adapter's offer. */
const DEVICES: Record<number, Record<string, number>> = {
  16: {},
  26: {
    maxSampledTexturesPerShaderStage: 26,
    maxStorageBuffersPerShaderStage: 10,
    maxStorageTexturesPerShaderStage: 8,
  },
  48: {
    maxSampledTexturesPerShaderStage: 48,
    maxStorageBuffersPerShaderStage: 10,
    maxStorageTexturesPerShaderStage: 8,
  },
}

/** The text of the blend module of a scene with water on `device`, every lane the programs may hold on: the fog and clouds a vertex
 *  lays, the translucency volume, the local fog volumes, the rectangle lights' pictures, the scene's reflection where the device grants it. */
const waterModuleCode = (device: GPUDevice, exclusion: boolean) =>
  blendShader(
    {},
    {
      water: waterWgsl({}, undefined, { clouds: true, fog: true }, false, undefined, exclusion),
      waterExcludes: exclusion,
      reads: { clouds: true, fog: true },
      localFog: true,
      translucencyVolume: true,
      rectPictures: true,
      reflectScene: grantsTranslucentReflection(device)
        ? translucentReflectionLight(device)
        : undefined,
    },
  )

/** That module, made on `device`. */
const waterModule = (device: GPUDevice, exclusion: boolean) =>
  device.createShaderModule({ code: waterModuleCode(device, exclusion) })

test('the water is drawn on a device of 16, 26 and 48 sampled textures a stage, and none of its passes binds past the device', async () => {
  for (const [sampled, limits] of Object.entries(DEVICES))
    for (const exclusion of [false, true]) {
      const where = `${sampled} sampled textures, exclusion ${exclusion}`
      // The kit's device refuses a layout past its limits and a pipeline whose entry points read a binding its layout lacks or hides.
      const { device, pipelineLayouts } = fakeDevice({ limits })
      const { full } = blendLayoutsFor(device, false)
      assert.ok(waterDrawable(device, blendLayoutEntriesOf(full)!, exclusion), `${where}: drawn`)
      const world = { exclusion, objectShadow: false }
      await createWaterPipelines(
        device,
        waterModule(device, exclusion),
        full,
        true,
        true,
        world,
      ).prepare()
      assert.ok(pipelineLayouts.length > 0, `${where}: built`)
      for (const layout of pipelineLayouts)
        for (const { limit, kind, count } of stageBindingCounts(layout)) {
          const max = limitOf(limit, limits)
          assert.ok(count <= max, `${where}: ${count} ${kind}, past ${max}`)
        }
    }
})

test('pure water, no base material over it (opacity 0), is shaded wherever its depth is drawn: both keep their fragments by one test', () => {
  // A blend layer's prologue drops a fragment of no opacity (`blendClear`): a shading that took it would drop every pixel of pure water
  // while its depth is drawn and handed over, the scene behind left as it was.
  const { device } = fakeDevice()
  for (const exclusion of [false, true]) {
    const code = waterModuleCode(device, exclusion)
    const reached = { shading: ['fsWater'], depth: ['fsWaterDepth'] }
    for (const [stage, entry] of Object.entries(reached)) {
      const text = reachedFunctions(code, entry, {}),
        where = `exclusion ${exclusion}: the ${stage}`
      assert.doesNotMatch(text, /\bblendClear\(/, `${where} drops a fragment of no opacity`)
      assert.match(text, /if\(!waterKeeps\(/, `${where} keeps by the water's test`)
    }
  }
})

/** The sampled textures the fragment stage of a pipeline over `groups` binds. */
const fragmentTextures = (groups: readonly (readonly GPUBindGroupLayoutEntry[])[]) =>
  groups.flat().filter((entry) => entry.texture && entry.visibility & GPUShaderStage.FRAGMENT)
    .length

test("each pass binds the sampled textures it reads and no more: WebGPU's sixteen hold the shading with an exclusion volume's table, and the composite", () => {
  const { device } = fakeDevice()
  const blend = blendLayoutEntriesOf(blendLayoutsFor(device, false).full)!
  const reflection = reflectionForwardEntries(device)
  // The blend group's fourteen in the fragment stage, the reflection's two: the water's group whole past them was twenty-three, twenty-four
  // with the table, in every pass.
  assert.equal(fragmentTextures([blend]), 14)
  assert.equal(fragmentTextures([reflection]), 2)
  // The shading: the blend group but the fog's volume and cubemap, the translucency volume and the volumes' camera map (10), the scene's
  // copy, its depth and the refraction mask, the table.
  const shade = [waterBlendEntries('shade', blend), reflection, waterGroupEntries('shade', true)]
  assert.equal(fragmentTextures(shade), 16)
  // The composite: the blend group but the atlases' six lanes (8), the depth and mask behind, the surface, its depth and the sun.
  const composite = [
    waterBlendEntries('composite', blend),
    reflection,
    waterGroupEntries('composite'),
  ]
  assert.equal(fragmentTextures(composite), 16)
  const warn = mock.method(console, 'warn', () => {})
  try {
    assert.ok(waterDrawable(device, blend, true))
    assert.equal(warn.mock.callCount(), 0, 'nothing said where the water is drawn')
  } finally {
    warn.mock.restore()
  }
})

test('a device that cannot hold a pass of the water draws the rest without it, said once by name with the counts', () => {
  // A device short of WebGPU's guarantee: what a pass binds past it is counted before any layout is made, never handed to the device.
  const { device } = fakeDevice()
  const short = {
    limits: { ...device.limits, maxSampledTexturesPerShaderStage: 8 },
    features: device.features,
  } as unknown as GPUDevice
  const blend = blendLayoutEntriesOf(blendLayoutsFor(device, false).full)!
  const warn = mock.method(console, 'warn', () => {})
  try {
    assert.equal(waterDrawable(short, blend, true), false)
    assert.equal(waterDrawable(short, blend, false), false)
    assert.equal(warn.mock.callCount(), 1, 'said once a device')
    const said = String(warn.mock.calls[0].arguments[0])
    assert.match(said, /single-layer water is not drawn on this device/)
    assert.match(said, /its shading binds \d+ sampled textures in the fragment stage of 8/)
    assert.match(said, /its depth pass binds 15 sampled textures in the fragment stage of 8/)
  } finally {
    warn.mock.restore()
  }
})
