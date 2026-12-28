import test from 'node:test'
import assert from 'node:assert/strict'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { layoutEntriesOf } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { stageBindingCounts } from '../../../../../tests/kit/fakeDevice/limitRules.ts'
import { HAIR_SHADERS } from '../../gpu/core/engineShaders.hair.fixture.ts'
import { autoLayoutGroups } from '../../gpu/core/wgslLayoutMatch.fixture.ts'
import { hairLayoutEntries, indirectLayoutEntries } from '../../lighting/deferred/layoutEntries.ts'
import { hairMaskWgsl, hairSampleWgsl } from '../sampledLights/kit.fixture.ts'
import { reflectionLayout } from '../../lighting/rays/view/layouts.ts'
import { addedStageSceneEntries } from '../bounce/kit.fixture.ts'
import { envLayout } from './environment.ts'
import { hairLightLayout } from './hairLightPass.ts'
import { lightingSizesOf } from './lighting.ts'

installGpuGlobals()

/** The storage buffers a stage is granted by the browser of a common laptop. */
const GRANTED = 10

type Groups = readonly { entries: readonly GPUBindGroupLayoutEntry[] }[]

/** The stages of `groups` that bind more storage buffers than granted, one line each. */
const past = (what: string, groups: Groups) =>
  stageBindingCounts({ bindGroupLayouts: groups as unknown as GPUBindGroupLayout[] })
    .filter(({ limit, count }) => limit === 'maxStorageBuffersPerShaderStage' && count > GRANTED)
    .map(({ kind, count }) => `${what}: ${count} ${kind}`)

/** Every way to set `names`, each on and off. */
const variants = <Name extends string>(names: readonly Name[]) =>
  Array.from(
    { length: 2 ** names.length },
    (_, bits) =>
      Object.fromEntries(names.map((name, at) => [name, !!(bits & (1 << at))])) as Record<
        Name,
        boolean
      >,
  )

const said = (variant: Record<string, boolean>) =>
  Object.keys(variant)
    .filter((name) => variant[name])
    .join(' ') || 'plain'

test("the strands' light and sky passes bind ten storage buffers a stage at most, in every variant", () => {
  const { device } = fakeDevice()
  const hair = { entries: layoutEntriesOf(hairLightLayout(device)) }
  const found: string[] = []
  for (const v of variants(['lobes', 'profiled', 'contact', 'sampled', 'volume'])) {
    const entries = hairLayoutEntries(v.lobes, v.profiled, v.contact, v.sampled, v.volume)
    appendAll(found, past(`light ${said(v)}`, [{ entries }, hair]))
  }
  const sky = [
    'bounce',
    'skyShadowing',
    'lobes',
    'cubed',
    'capsule',
    'captured',
    'closures',
  ] as const
  for (const v of variants(sky))
    appendAll(found, past(`sky ${said(v)}`, [{ entries: indirectLayoutEntries(v) }, hair]))
  assert.deepEqual(found, [])
})

test("the strands' environment kernels bind ten storage buffers at most, as a stage of the view probes' pass", () => {
  const { device } = fakeDevice()
  const found: string[] = []
  const lights = ['r32uint', 'rg11b10ufloat', 'rgba16float', 'rgba32float'] as const
  const reflection = { entries: layoutEntriesOf(reflectionLayout(device)) }
  for (const light of lights)
    for (const mode of ['sh', 'adhoc', 'uniform'] as const)
      appendAll(
        found,
        past(`environment ${mode} ${light}`, [
          { entries: addedStageSceneEntries(light) },
          reflection,
          { entries: layoutEntriesOf(envLayout(device, mode)) },
        ]),
      )
  assert.deepEqual(found, [])
})

test('the slots of the lights and the masks after them fit one storage binding, the masks at a binding offset', () => {
  const nodes = { capacity: 1000 }
  for (const count of [0, 1, 64, 65, 300])
    for (const bytes of [2 ** 14, 2 ** 16, 2 ** 20]) {
      const rt = { lights: { store: { count } } } as Parameters<typeof lightingSizesOf>[0]
      const device = { limits: { maxStorageBufferBindingSize: bytes } as GPUSupportedLimits }
      const sizes = lightingSizesOf(rt, device, nodes, 100)!
      assert.ok(sizes.ranks >= count && (sizes.ranks * 4) % 256 === 0)
      assert.ok(sizes.perBatch >= 1)
      assert.ok((sizes.ranks + sizes.perBatch * sizes.stride) * 4 <= bytes)
    }
})

test('the masks fit the largest buffer of the device where it is less than its binding', () => {
  const rt = { lights: { store: { count: 8 } } } as Parameters<typeof lightingSizesOf>[0]
  const bytes = 2 ** 16
  const limits = {
    maxStorageBufferBindingSize: 2 ** 20,
    maxBufferSize: bytes,
  } as GPUSupportedLimits
  const sizes = lightingSizesOf(rt, { limits }, { capacity: 1000 }, 100)!
  assert.ok((sizes.ranks + sizes.perBatch * sizes.stride) * 4 <= bytes)
})

test('no other program of the strands reads more than ten storage buffers in a stage', () => {
  const programs = {
    ...HAIR_SHADERS,
    SAMPLED_DRAWS: hairSampleWgsl(),
    SAMPLED_MASKS: hairMaskWgsl(false),
    SAMPLED_MASKS_MIP: hairMaskWgsl(true),
  }
  const found: string[] = []
  for (const [name, code] of Object.entries(programs))
    for (const [, entryPoint] of code.matchAll(/@(?:vertex|fragment|compute)\b[^{]*?\bfn (\w+)\(/g))
      appendAll(
        found,
        past(`${name} ${entryPoint}`, autoLayoutGroups([{ code, entryPoint: entryPoint! }])),
      )
  assert.deepEqual(found, [])
})
