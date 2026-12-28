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
import { PENUMBRA_REACH } from '../denoise/denoiseWgsl.ts'
import { sizeOf } from '../denoise/penumbraTiles.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { projectionKit } from './projectionKit.fixture.ts'
import { camera, sun } from './projectionScene.fixture.ts'
import { firstPersonSuns, pipelinesFor, sunDisksPass } from './projectionPipelines.ts'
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

test('a tile’s flag gives each of its suns the distance its disk is read out to, held to the pixels listed along the light alone; a tile past the list, none', () => {
  const layout = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 })
  const SINE = Math.sin((0.2678 * Math.PI) / 180)
  const TANGENT = SINE / Math.sqrt(1 - SINE * SINE)
  const LOW = (5 * Math.PI) / 180
  const run = shaderRun<{
    pagedShadowDiskTile: (rank: number) => number[]
    pagedShadowDiskOf: (
      k: number,
      size: number,
      at: number[],
      n: number[],
      noise: number[],
    ) => {
      farthest: number
      tangent: number
      noise: number[]
      axis: number[]
      held: number[]
      lines: number
      steps: number
    }
  }>(
    pagedShadowSunsProjectionWgsl(layout, 'gbuffer', false, true),
    ['pagedShadowDiskTile', 'pagedShadowDiskOf'],
    {
      pagedShadowDiskList: [2, 9, 4],
      pagedShadowDiskFlags: Array.from({ length: 16 }, (_, i) => i * 0x100),
      // A wall that faces the eye, ten away, a hundred pixels a unit; the second sun is five degrees over it.
      pagedShadowView: {
        projectionRect: [0, 0, 60, 24],
        traceRays: [0, 0, 6, 0],
        shiftedToClip: new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0]),
        viewPixels: [2000, 2000, 1 / 2000, 1 / 2000],
        lights: [
          { direction: [0, 0, 1], sourceWord: f32Bits(SINE) },
          { direction: [0, Math.cos(LOW), Math.sin(LOW)], sourceWord: f32Bits(SINE) },
        ],
      },
    },
  )
  assert.deepEqual(run.pagedShadowDiskTile(0), [1, 1, 0x900], 'eight tiles across')
  assert.deepEqual(run.pagedShadowDiskTile(1), [4, 0, 0x400])
  assert.deepEqual(run.pagedShadowDiskTile(2), [0, 0, 0])
  // An occluder twenty away: nine pixels across the light, a hundred along the low sun's, held to 32.
  const across = 20 * TANGENT * 100
  const along = across / Math.sin(LOW)
  for (const [k, share] of [
    [0, 1],
    [1, PENUMBRA_REACH / along],
  ] as const) {
    const size = sizeOf(across)
    const disk = run.pagedShadowDiskOf(k, size, [0, 0, -10], [0, 0, 1], [0.25, 0.75])
    const far = disk.farthest / 20
    assert.ok(far >= 0.999 && far < 1.1, `sun ${k}: ${disk.farthest} for 20`)
    assert.ok(Math.abs(disk.tangent - TANGENT) < 1e-6)
    assert.deepEqual(disk.noise, [0.25, 0.75])
    assert.deepEqual([disk.lines, disk.steps], [6, 6], 'the steps asked of a sun’s trace')
    assert.ok(Math.abs(disk.held[0]! * far - share) < 0.1, `sun ${k}: ${disk.held}`)
    assert.equal(disk.held[1], 1, 'whole across the light')
    // Along the low sun's lean, across its light.
    const axis = k ? [0, -Math.sin(LOW), Math.cos(LOW)] : [0, 0, 0]
    const off = Math.abs(axis.reduce((sum, c, i) => sum + c * disk.axis[i]!, 0))
    assert.ok(Math.abs(off - k) < 1e-5, `${disk.axis}`)
  }
})

test('at the side of a wide view the disk is read out to its occluder, and held by the size the lens draws it at', () => {
  const layout = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 })
  const TANGENT = 0.01
  const HEIGHT = 1000
  const unit = (v: number[]) => v.map((c) => c / Math.hypot(...v))
  const direction = unit([0.5, 0.3, 0.2])
  for (const fov of [60, 75]) {
    const p = 1 / Math.tan((fov * Math.PI) / 360)
    const run = shaderRun<{
      pagedShadowDiskOf: (...args: unknown[]) => { farthest: number; held: number[] }
    }>(pagedShadowSunsProjectionWgsl(layout, 'gbuffer', false, true), ['pagedShadowDiskOf'], {
      pagedShadowView: {
        shiftedToClip: new Mat([(p * 9) / 16, 0, 0, 0, 0, p, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0]),
        traceRays: [0, 0, 4, 0],
        viewPixels: [(HEIGHT * 16) / 9, HEIGHT, 0, 0],
        lights: [{ direction, sourceWord: f32Bits(TANGENT / Math.hypot(1, TANGENT)) }],
      },
    })
    const scale = (p * HEIGHT) / 2
    const pixel = ([x, y, z]: number[]) => [(-scale * x!) / z!, (scale * y!) / z!]
    // A wall ten away at nine tenths of the view's side, an occluder a hundred over it.
    const at = [(0.9 * 10 * (16 / 9)) / p, (-0.7 * 10) / p, -10]
    const from = pixel(at)
    // The disk's rim, a small one, taken along the light onto the wall: its least and most radius in the screen.
    const u = unit([-direction[1]!, direction[0]!, 0])
    const v = [0, 1, 2].map(
      (i) => direction[(i + 1) % 3]! * u[(i + 2) % 3]! - direction[(i + 2) % 3]! * u[(i + 1) % 3]!,
    )
    let [least, most] = [Infinity, 0]
    for (let i = 0; i < 3600; i++) {
      const [a, b] = [Math.cos((i * Math.PI) / 1800), Math.sin((i * Math.PI) / 1800)]
      const e = u.map((c, j) => 1e-5 * (a * c + b * v[j]!))
      const rim = pixel(at.map((c, j) => c + e[j]! - (direction[j]! * e[2]!) / direction[2]!))
      const radius = (Math.hypot(rim[0]! - from[0]!, rim[1]! - from[1]!) / 1e-5) * TANGENT * 100
      least = Math.min(least, radius)
      most = Math.max(most, radius)
    }
    const size = sizeOf((100 * TANGENT * scale) / 10)
    const disk = run.pagedShadowDiskOf(0, size, at, [0, 0, 1], [0.5, 0.5])
    assert.ok(disk.farthest >= 100 * 0.999 && disk.farthest < 100 * 1.1, `${disk.farthest}`)
    const far = disk.farthest / 100
    for (const [axis, radius] of [most, least].entries()) {
      const held = Math.min(1, PENUMBRA_REACH / (radius * far))
      assert.ok(Math.abs(disk.held[axis]! / held - 1) < 0.01, `${disk.held} for ${radius}`)
    }
  }
})

test('the opaque disks run without the first-person clipmap’s trace while no sun holds one, by the module and the layout of those that do', () => {
  const { device } = projectionKit()
  const p = pipelinesFor(
    device,
    pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35 }),
  )
  const [without, held] = [sunDisksPass(p, 'opaque'), sunDisksPass(p, 'opaqueFirstPerson')]
  assert.equal(without.module, held.module)
  assert.equal(without.groupLayout, held.groupLayout)
  assert.notEqual(without.pipeline, held.pipeline)
  assert.equal(firstPersonSuns([sun]), false)
  assert.equal(
    firstPersonSuns([sun, { ...sun, firstPersonMapId: 0 }]),
    true,
    'the first map is a map',
  )
})
