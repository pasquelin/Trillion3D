// The suns' disks over the tiles their penumbra reaches (`sunDisksProjection.ts`): encoded once the kernels are compiled, the marks then the
// disks, dispatched over the list the marks wrote, into the suns' own mask; its kernel run in JavaScript (`shaderRun.fixture.ts`): the
// listed tiles' suns alone written, each disk read out to the reach its tile's flag keeps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { fakeHizDepth } from '../../../../lighting/shadows/pagedShadow/hizDepth.fixture.ts'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { f32Bits } from '../../../../../../math/src/float/bits.ts'
import { SHADOW_MAP_DEFAULTS_FOR_TEST } from '../denoise/denoise.fixture.ts'
import { PENUMBRA_REACH_STEPS } from '../denoise/denoiseWgsl.ts'
import { projectionKit } from './projectionKit.fixture.ts'
import { camera, sun } from './projectionScene.fixture.ts'
import { encodeSunDisks } from './sunDisksProjection.ts'
import { PAGED_SHADOW_PROJECTION_BINDING, pagedShadowSunsProjectionWgsl } from './projectionWgsl.ts'

const [WIDTH, HEIGHT] = [64, 32]
const view = (label: string) => ({ label }) as unknown as GPUTextureView

for (const front of [false, true])
  test(`${front ? 'the front layer’s' : 'the opaque surfaces’'} disks are read over the tiles the marks list, once their kernels are compiled`, async () => {
    const kit = projectionKit()
    const { device, res, encoder, dispatches } = kit
    kit.project([sun])
    const mask = view('mask')
    const gate = { resourcesChanged() {} }
    const source = {
      ...{ depth: view('depth'), normalRough: view('normals'), flags: view('flags') },
      ...{ subsurface: view('subsurface'), lobes: view('lobes') },
    }
    const held = {}
    const encode = () => {
      const steps = new ComputeRun().begin(encoder)
      const done = encodeSunDisks(
        steps,
        res,
        held,
        {
          ...{ device, gate, hizDepth: fakeHizDepth, width: WIDTH, height: HEIGHT, camera },
          ...{ frameIndex: 1, integrates: true, lights: [sun] },
        },
        { ...SHADOW_MAP_DEFAULTS_FOR_TEST.view, width: WIDTH, height: HEIGHT },
        source,
        mask,
        front,
      )
      steps.end()
      return done
    }
    assert.equal(encode(), false, 'the filtered read stands while they compile')
    await pipelinesSettled(device)
    const before = dispatches.length
    assert.equal(encode(), true)
    assert.deepEqual(
      dispatches.slice(before).map(({ entryPoint }) => entryPoint),
      ['pagedShadowPenumbraMark', 'pagedShadowDenoiseArgs', 'pagedShadowProjectSunDisks'],
    )
    const { tiles } = (held as { denoise: { tiles: Record<string, GPUBuffer> } }).denoise
    const group = kit.bindGroups.findLast((g) =>
      [...g.entries].some((e) => e.binding === PAGED_SHADOW_PROJECTION_BINDING.diskList),
    )!
    const bound = (binding: number) =>
      [...group.entries].find((e) => e.binding === binding)?.resource
    assert.deepEqual(bound(PAGED_SHADOW_PROJECTION_BINDING.diskList), { buffer: tiles.list })
    assert.deepEqual(bound(PAGED_SHADOW_PROJECTION_BINDING.diskFlags), { buffer: tiles.flags })
    assert.equal(bound(PAGED_SHADOW_PROJECTION_BINDING.mask), mask, 'the suns’ own mask, in place')
  })

test('with every cut, the kernel binds no more storage buffers than a stage is given at least', () => {
  for (const shadowPrefilteredDistant of [false, true]) {
    const layout = pagedShadowLayout({
      ...{ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 },
    } as const)
    const code = pagedShadowSunsProjectionWgsl(
      { ...layout, prefilteredDistant: shadowPrefilteredDistant },
      'gbuffer',
      true,
      true,
    )
    assert.ok(code.match(/var<storage/g)!.length <= 8, `${shadowPrefilteredDistant}`)
  }
})

test('a tile’s flag gives each of its suns the distance its disk is read out to; a tile past the list, none', () => {
  const layout = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 })
  const SINE = 0.1
  const run = shaderRun<{
    pagedShadowDiskTile: (rank: number) => number[]
    pagedShadowDiskOf: (
      k: number,
      steps: number,
      at: number[],
      n: number[],
      noise: number[],
    ) => number[]
  }>(
    pagedShadowSunsProjectionWgsl(layout, 'gbuffer', false, true),
    ['pagedShadowDiskTile', 'pagedShadowDiskOf'],
    {
      pagedShadowDiskList: [2, 9, 4],
      pagedShadowDiskFlags: Array.from({ length: 16 }, (_, i) => i * 0x100),
      pagedShadowView: { projectionRect: [0, 0, 60, 24], lights: [{ sourceWord: f32Bits(SINE) }] },
      // Twelve pixels a unit of distance.
      pagedShadowPenumbraReach: (_k: number, distance: number) => 12 * distance,
    },
  )
  assert.deepEqual(run.pagedShadowDiskTile(0), [1, 1, 0x900], 'eight tiles across')
  assert.deepEqual(run.pagedShadowDiskTile(1), [4, 0, 0x400])
  assert.deepEqual(run.pagedShadowDiskTile(2), [0, 0, 0])
  const [reach, tangent, ...noise] = run.pagedShadowDiskOf(
    0,
    6 * PENUMBRA_REACH_STEPS,
    [],
    [],
    [0.25, 0.75],
  )
  assert.ok(Math.abs(reach! - 0.5) < 1e-6, 'six pixels, at twelve a unit')
  assert.ok(Math.abs(tangent! - SINE / Math.sqrt(1 - SINE * SINE)) < 1e-6)
  assert.deepEqual(noise, [0.25, 0.75])
})
