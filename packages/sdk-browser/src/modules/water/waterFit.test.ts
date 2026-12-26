// The thin water's passes fit every device the engine draws on. Each binds what it reads: the shading and the composite their part
// of the blend group (`waterBlendLayout`), of the reflection's and of the water's own (`waterGroupEntries`), the depth pass the volumes'
// table alone. Every water pipeline is made on the kit's device, which refuses a layout past its limits and an entry point that reads a
// binding its layout lacks or hides, on every rung of the blends' grant ladder (each limit where a set of grants begins:
// `blendTextureBudget`, `objectShadowAtlasRead`): a reader that outgrows a rung is red here before a device sees it. And the shading draws
// every fragment the depth pass draws: both keep theirs by the water's one test (`waterKeeps`), pure water included.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { limitOf, stageBindingCounts } from '../../../../../tests/kit/fakeDevice/limitRules.ts'
import { blendLayoutEntriesOf, blendLayoutsFor } from '../../blend/groupLayouts.ts'
import { blendShader } from '../../blend/shader.ts'
import { reachedFunctions } from '../../materials/texture/shaderRule.fixture.ts'
import { blendTextureBudget } from '../../gpu/core/stageStorage.ts'
import { BLEND_SAMPLED_TEXTURES_ALL } from '../../gpu/core/stageLimits.fixture.ts'
import { objectShadowAtlasRead } from '../../gpu/core/objectShadowRead.ts'
import {
  grantsTranslucentReflection,
  translucentReflectionLight,
} from '../../gpu/core/translucentReflection.ts'
import { reflectionForwardEntries } from '../../lighting/reflections/forwardLayout.ts'
import { createWaterPipelines, waterGroupEntries } from './waterPipelines.ts'
import { WATER_SHADE_TEXTURES, waterBlendEntries, waterFogFits } from './waterBlendGroups.ts'
import { waterWgsl } from './waterStageWgsl.ts'
import { waterScenePipelines } from './passes/waterSceneStages.ts'

/** A desktop adapter's limits at `sampled` sampled textures a stage: ten storage buffers and eight storage textures a stage. */
const desktopLimits = (sampled: number) => ({
  maxSampledTexturesPerShaderStage: sampled,
  maxStorageBuffersPerShaderStage: 10,
  maxStorageTexturesPerShaderStage: 8,
})

/** The devices the water is made on with every lane of its programs: WebGPU's guarantee, a device of 26 (every blend feature granted), a
 *  desktop adapter's offer. */
const DEVICES: Record<number, Record<string, number>> = {
  16: {},
  26: desktopLimits(26),
  48: desktopLimits(48),
}

/** The text of the blend module of a scene with water on `device`, every lane the programs may hold on: the fog and clouds a vertex
 *  lays, the translucent light volume, the fog spheres, the rectangle lights' pictures, the scene's reflection where the device grants it. */
const waterModuleCode = (device: GPUDevice, exclusion: boolean, ripples = false) =>
  blendShader(
    {},
    {
      water: waterWgsl(
        {},
        undefined,
        { clouds: true, fog: true },
        false,
        undefined,
        exclusion,
        ripples,
      ),
      waterExcludes: exclusion,
      reads: { clouds: true, fog: true },
      fogSphere: true,
      translucentLightVolume: true,
      rectPictures: true,
      reflectScene: grantsTranslucentReflection(device)
        ? translucentReflectionLight(device)
        : undefined,
    },
  )

/** That module, made on `device`. */
const waterModule = (device: GPUDevice, exclusion: boolean, ripples = false) =>
  device.createShaderModule({ code: waterModuleCode(device, exclusion, ripples) })

test('the water is drawn on a device of 16, 26 and 48 sampled textures a stage, and none of its passes binds past the device', async () => {
  for (const [sampled, limits] of Object.entries(DEVICES))
    for (const [exclusion, ripples] of [
      [false, false],
      [true, false],
      [false, true],
      // Both where the device holds one more texture: else the volumes alone (`ripplesFit`).
      ...(Number(sampled) > 16 ? [[true, true] as const] : []),
    ] as const) {
      const where = `${sampled} sampled textures, exclusion ${exclusion}, ripples ${ripples}`
      // The kit's device refuses a layout past its limits and a pipeline whose entry points read a binding its layout lacks or hides.
      const { device, pipelineLayouts } = fakeDevice({ limits })
      const { full } = blendLayoutsFor(device, false)
      const world = { exclusion, ripples, objectShadow: false }
      await createWaterPipelines(
        device,
        waterModule(device, exclusion, ripples),
        full,
        true,
        true,
        world,
      ).prepare()
      // The pass's own programs, its code's since they left the blend program (`PassSlotCode.ask`).
      await waterScenePipelines(device).prepare()
      assert.ok(pipelineLayouts.length > 0, `${where}: built`)
      for (const layout of pipelineLayouts)
        for (const { limit, kind, count } of stageBindingCounts(layout)) {
          const max = limitOf(limit, limits)
          assert.ok(count <= max, `${where}: ${count} ${kind}, past ${max}`)
        }
    }
})

/** What the blends spend `sampled` sampled textures a stage on, their layers sorted or not: the features granted (`blendTextureBudget`)
 *  and the object shadow's read (`objectShadowAtlasRead`). */
function grantsAt(sampled: number, sorts: boolean) {
  const device = { limits: desktopLimits(sampled) } as unknown as Pick<GPUDevice, 'limits'>
  const { granted } = blendTextureBudget(device, sorts)
  return `${[...granted].join()} ${objectShadowAtlasRead(device, sorts)}`
}

/** The rungs of the blends' grant ladder, their layers sorted or not: from WebGPU's sixteen to every feature granted
 *  (`BLEND_SAMPLED_TEXTURES_ALL`), each limit where a set of grants begins — its tightest, where a reader of that set has
 *  the least room. */
const ladder = (sorts: boolean) =>
  Array.from({ length: BLEND_SAMPLED_TEXTURES_ALL - 15 }, (_, at) => 16 + at).filter(
    (sampled) => sampled === 16 || grantsAt(sampled, sorts) !== grantsAt(sampled - 1, sorts),
  )

test('the ladder begins each set of grants at its tightest rung, the object shadow read without the reflection among them', () => {
  // Unsorted: the read packed (18), then sampled (19), with no reflection (granted from 23). Sorted: the collect (18), the read packed
  // (19), then sampled (20).
  for (const rung of [18, 19]) assert.ok(ladder(false).includes(rung), `unsorted, ${rung}`)
  for (const rung of [18, 19, 20]) assert.ok(ladder(true).includes(rung), `sorted, ${rung}`)
})

test('every water pipeline fits every rung of the grant ladder, its object shadow read or not and its layers sorted or not', async () => {
  for (const sorts of [false, true])
    for (const sampled of ladder(sorts))
      for (const objectShadow of [false, true]) {
        const where = `${sampled} sampled textures, object shadow ${objectShadow}, sorted ${sorts}`
        const { device, pipelineLayouts } = fakeDevice({ limits: desktopLimits(sampled) })
        const { full } = blendLayoutsFor(device, objectShadow, sorts)
        // The layouts alone are made here, on a module that reads none: the kit's device refuses one past its limits, and the bindings
        // the programs read are held above, every lane on. The variant for a world with an exclusion volume binds the most: its shading
        // the table past the plain one's, its depth pass the table.
        const module = device.createShaderModule({ code: '' })
        const world = { exclusion: true, objectShadow }
        await assert.doesNotReject(
          async () => createWaterPipelines(device, module, full, true, true, world).prepare(),
          where,
        )
        await assert.doesNotReject(async () => waterScenePipelines(device).prepare(), where)
        assert.ok(pipelineLayouts.length > 0, `${where}: built`)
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
    // The shading begins its surface as a blend layer does, by the one function both call: a step added there reaches the water.
    for (const caller of ['fsWater', 'fsWaterFogged', 'blendLayer'])
      assert.match(reachedFunctions(code, [caller], {}), /\bfn blendLayerBegin\(/, caller)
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
  // The blend group's fourteen in the fragment stage, the reflection's two: the water's whole group past them would be twenty-three,
  // twenty-four with the table, in every pass.
  assert.equal(fragmentTextures([blend]), 14)
  assert.equal(fragmentTextures([reflection]), 2)
  // The shading: the blend group but the fog's volume and cubemap, the translucent light volume and the volumes' camera map (10), the scene's
  // copy, its depth and the refraction mask, the table.
  const shade = [waterBlendEntries('shade', blend), reflection, waterGroupEntries('shade', true)]
  assert.equal(fragmentTextures(shade), 16)
  // The fog of the sky it shows takes the volume and the cubemap: past sixteen, so there the water shows the sky unfogged.
  const fogged = fragmentTextures([waterBlendEntries('shade', blend, true)])
  assert.equal(fogged, 12)
  // With the ripples' images, the most the shading reads.
  assert.equal(fragmentTextures([waterGroupEntries('shade', true)]) + 1, WATER_SHADE_TEXTURES)
  const fits = (sampled: number) => {
    const { device: held } = fakeDevice({ limits: desktopLimits(sampled) })
    return waterFogFits(held, blendLayoutsFor(held, false).full)
  }
  assert.deepEqual([16, 48].map(fits), [false, true])
  // The composite: the blend group but the atlases' six lanes (8), the depth and mask behind, the surface, its depth and the sun.
  const composite = [
    waterBlendEntries('composite', blend),
    reflection,
    waterGroupEntries('composite'),
  ]
  assert.equal(fragmentTextures(composite), 16)
})
