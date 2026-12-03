// The parameters of the raster's view passes (`PagedShadowRenderParams`): what each pass's slot carries of
// the frame — which casters a sun's far-shadow test reaches, the draw distances the casters take,
// the main view's filter — and where the slots lie on a device that aligns its uniforms wider. (The
// chunks of rows these slots were once laid by are gone: one cull and one raster a view pass.)
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commandArgs } from '../../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { replayWrites } from '../../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import type { PagedShadowRenderScene } from './renderPass.ts'
import { pagedShadowWriteLights } from './renderParams.ts'
import {
  encodeLights,
  encodeRows,
  LOW_DISPATCH,
  manyLights,
  compiled,
  paramWords,
} from '../recordingRaster.fixture.ts'
import {
  PAGED_SHADOW_RENDER_ARGS_BIN,
  PAGED_SHADOW_RENDER_ARGS_SOFTWARE,
  PAGED_SHADOW_RENDER_ARGS_SOFTWARE_ALL,
  PAGED_SHADOW_RENDER_ARGS_SOFTWARE_STATIC,
  PAGED_SHADOW_RENDER_PARAMS,
} from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import { pagedShadowRenderCandidatesWgsl } from './renderCandidatesWgsl.ts'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowRenderComputePipes } from './renderPipes.ts'
import { pagedShadowDescentPipes } from '../traversal/traversalPass.ts'
import { bindingsOutsideLayouts } from '../recordingRaster.fixture.ts'

import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import {
  DRAW_DISTANCE_MARK,
  DRAW_INSTANCE_MARK,
  DRAW_FAR_WORD,
  DRAW_NEAR_WORD,
  MARK_WORD,
} from '../../../../geometry/dag/frameTable.ts'
import { f32Bits } from '../../../../../../math/src/float/bits.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'

const LIMITS = { maxStorageBufferBindingSize: 1 << 27, maxBufferSize: 1 << 27 }

/** The raster of the 200 000 rows under `scene` on a device of `limits`: the device, what the
 *  encoding returned and the words of the parameter slots, `stride` words apart. */
function encoded(scene: Partial<PagedShadowRenderScene>, limits: Record<string, number> = {}) {
  const fake = fakeDevice({ limits: { ...LIMITS, ...limits } })
  const stats = encodeRows(fake.device, fake.device.createCommandEncoder(), scene)
  return { fake, stats, ...paramWords(fake) }
}

test('a device aligning at 512 lays the view passes’ parameter slots 512 bytes apart', async () => {
  // A sun and 200 point lights on a device whose dispatches have 500 rows: three view passes.
  const { fake, stats } = await encodeLights(
    manyLights(200),
    {},
    {
      ...LIMITS,
      ...LOW_DISPATCH,
      minUniformBufferOffsetAlignment: 512,
    },
  )
  // Every group set with a dynamic offset: the passes' parameters, the candidates' at 0.
  const offsets = new Set(
    [...fake.computePasses, ...fake.passes]
      .flatMap(({ commands }) => commandArgs(commands, 'setBindGroup'))
      .flatMap(([, , dynamic]) =>
        (dynamic as number[] | undefined)?.length ? [(dynamic as number[])[0]] : [],
      ),
  )
  assert.equal(stats.passes, 3)
  assert.deepEqual(
    [...offsets].sort((a, b) => a - b),
    Array.from({ length: stats.passes }, (_, p) => p * 512),
  )
})

test('every view pass’s parameters say which draw distances the casters take, and their scale', () => {
  const cases = [
    [undefined, 0],
    [{ scale: 1, instances: false }, 1],
    [{ scale: 2.5, instances: true }, 3],
  ] as const
  for (const [drawDistance, flags] of cases) {
    const { stats, words, stride } = encoded({ drawDistance })
    const floats = new Float32Array(words.buffer),
      { at } = PAGED_SHADOW_RENDER_PARAMS
    for (let c = 0; c < stats.passes; c++) {
      // Bit 0 the objects of their own, bit 1 the instances of an instanced mesh.
      assert.equal(words[c * stride + at.drawDistances], flags, `${c}`)
      assert.equal(floats[c * stride + at.viewDistanceScale], drawDistance?.scale ?? 1, `${c}`)
    }
  }
})

test('the main view’s filter reaches the candidates: its buffer in their group, its first word in every view pass’s parameters', () => {
  const frames = {} as GPUTextureView
  const [cold, clusters, worlds] = [{}, {}, {}] as GPUTextureView[]
  for (const base of [undefined, 12]) {
    const fake = fakeDevice({ limits: LIMITS })
    const bits = fake.device.createBuffer({ size: 64, usage: GPUBufferUsage.STORAGE })
    const filter = base === undefined ? undefined : { buffer: bits, base }
    const encoder = fake.device.createCommandEncoder()
    const { passes } = encodeRows(fake.device, encoder, {
      world: { cold, frames, clusters, worlds, filter },
    })
    const bound = fake.bindGroups.filter(({ entries }) =>
      [...entries].some(({ resource }) => resource === frames),
    )
    assert.ok(bound.length > 0)
    for (const { entries } of bound) {
      const held = [...entries][2].resource as { buffer: GPUBuffer }
      assert.equal(held.buffer === bits, base !== undefined, 'the buffer, or a stand-in word')
    }
    const { words, stride } = paramWords(fake)
    for (let c = 0; c < passes; c++)
      assert.equal(words[c * stride + PAGED_SHADOW_RENDER_PARAMS.at.filterBase], base ?? 0, `${c}`)
  }
})

test('the software half runs after each bin over its records, off without its page rows, both layers in one dispatch on a device with nine storage buffers', async () => {
  const page = { layout: {} as GPUBindGroupLayout, group: {} as GPUBindGroup }
  for (const limit of [undefined, 9])
    for (const pageCompute of [undefined, page]) {
      const fake = fakeDevice({
        limits: { ...LIMITS, ...(limit ? { maxStorageBuffersPerShaderStage: limit } : {}) },
      })
      const stats = (await compiled(fake, () =>
        encodeRows(fake.device, fake.device.createCommandEncoder(), {
          pageCompute,
          hardwareEdge: 32,
        }),
      ))!
      const { words, stride } = paramWords(fake)
      const floats = new Float32Array(words.buffer)
      for (let c = 0; c < stats.passes; c++)
        assert.equal(
          floats[c * stride + PAGED_SHADOW_RENDER_PARAMS.at.hardwareEdge],
          pageCompute ? 32 : 0,
        )
      const order = fake.dispatches.map(({ entryPoint, offset }) => `${entryPoint}@${offset ?? ''}`)
      const bin = order.indexOf(`pagedShadowRenderBin@${PAGED_SHADOW_RENDER_ARGS_BIN * 4}`)
      // Each layer's dispatch reads the group count of its own bin; the one dispatch both layers'.
      const software = `@${PAGED_SHADOW_RENDER_ARGS_SOFTWARE * 4}`
      const staticLayer = `@${PAGED_SHADOW_RENDER_ARGS_SOFTWARE_STATIC * 4}`
      const both = `@${PAGED_SHADOW_RENDER_ARGS_SOFTWARE_ALL * 4}`
      assert.ok(bin > 0)
      assert.deepEqual(
        order.slice(bin + 1),
        !pageCompute
          ? []
          : limit
            ? [`pagedShadowRenderSoftware${both}`]
            : [
                `pagedShadowRenderSoftware${software}`,
                `pagedShadowRenderSoftwareStatic${staticLayer}`,
              ],
      )
    }
})

test('a caster whose object is out of the draw distances it names casts no shadow, from the main view’s eye', () => {
  const candidates = pagedShadowRenderCandidatesWgsl()
  // Placements 4 and 7 name 10 to 100 metres (7 an instance); placement 5 names none (its mark has no bit).
  const named = (w: number, mark: number): [string, number][] => [
    [`${w} ${MARK_WORD}`, mark],
    [`${w} ${DRAW_NEAR_WORD}`, f32Bits(10)],
    [`${w} ${DRAW_FAR_WORD}`, f32Bits(100)],
  ]
  const words = new Map([
    ...named(4, DRAW_DISTANCE_MARK),
    ...named(7, DRAW_DISTANCE_MARK | DRAW_INSTANCE_MARK),
    ...named(5, 0),
  ])
  const run = (params: object) =>
    shaderRun<{
      pagedShadowRenderOutsideDrawDistance: (w: number, delta: number[]) => boolean
    }>(candidates, ['pagedShadowRenderOutsideDrawDistance'], {
      ...wgslConstants(candidates),
      params,
      markOf: (w: number) => words.get(`${w} ${MARK_WORD}`) ?? 0,
      framesWord: (w: number, k: number) => words.get(`${w} ${k}`) ?? 0,
    })
  const on = run({ drawDistances: 1, viewDistanceScale: 1 })
  const out = (w: number, distance: number) =>
    on.pagedShadowRenderOutsideDrawDistance(w, [distance, 0, 0])
  assert.equal(out(4, 50), false, 'within its distances')
  assert.equal(out(4, 5), true, 'nearer than its nearest')
  assert.equal(out(4, 101), true, 'past its farthest')
  assert.equal(out(5, 5000), false, 'a placement that names none, whatever its words hold')
  assert.equal(out(6, 5000), false, 'nor one whose words are zero')
  const scaled = run({ drawDistances: 1, viewDistanceScale: 2 })
  assert.equal(
    scaled.pagedShadowRenderOutsideDrawDistance(4, [150, 0, 0]),
    false,
    'the scale doubles it',
  )
  const off = run({ drawDistances: 0, viewDistanceScale: 1 })
  assert.equal(
    off.pagedShadowRenderOutsideDrawDistance(4, [5000, 0, 0]),
    false,
    'the parameters say none',
  )
  // Bit 0 the objects of their own, bit 1 the instances: the host's switch takes the second away.
  const both = run({ drawDistances: 3, viewDistanceScale: 1 })
  for (const [kernel, w, is] of [
    [on, 4, true],
    [on, 7, false],
    [both, 7, true],
    [both, 4, true],
  ] as const)
    assert.equal(
      kernel.pagedShadowRenderOutsideDrawDistance(w, [5000, 0, 0]),
      is,
      `${w}, ${kernel === on}`,
    )
  // The candidate kernel takes it at the centre of the object, after the level of detail, before the
  // far-shadow depth.
  {
    const code = pagedShadowRenderCandidatesWgsl()
    const call = 'pagedShadowRenderOutsideDrawDistance(w,object.xyz)'
    assert.ok(code.indexOf(call) > code.indexOf('drawsCompared(true'), 'after the level of detail')
    assert.ok(code.indexOf(call) < code.indexOf('atomicAdd(&counts[0]'), 'before the append')
  }
  assert.equal(
    PAGED_SHADOW_RENDER_PARAMS.at.drawDistances !== undefined,
    true,
    'the parameters carry it',
  )
})

// Every compute pipeline of the raster binds what its entry reaches, whatever branch a run takes:
// WebGPU validates the module's static use against the layout — the cull with no test reaches the
// occlusion's group through the cull of a view, and binds a blank one.
test('every raster pipeline’s layout holds the bindings its entry reaches', () => {
  const fake = fakeDevice({ limits: LIMITS })
  const pipes = pagedShadowRenderComputePipes(
    fake.device,
    pagedShadowLayout({
      coverMode: 'suns',
      fullMapCapacity: 7,
    }),
  )
  for (const pipe of [pipes.cull, pipes.cullFirst, pipes.cullSecond, pipes.cullPost, pipes.bin])
    void pipe.pipeline
  void pipes.views.pipeline
  const descent = pagedShadowDescentPipes(
    fake.device,
    pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 7 }),
  )
  for (const pipe of [
    descent.views,
    descent.prepare,
    ...descent.levels,
    descent.postPrepare,
    descent.postNodes,
    descent.close,
    descent.arm,
  ])
    void pipe.pipeline
  assert.deepEqual(bindingsOutsideLayouts(fake), [])
})

// The table of the frame's lights holds each light's first map, its map count and its light
// groups as a mask, the default's for a light that names none: the cull leaves out a caster that
// shares none with the light.
test('the table of lights carries each light’s channels, the default for one that names none', () => {
  const { device, writes } = fakeDevice()
  const buffer = device.createBuffer({
    size: 64,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  pagedShadowWriteLights(device, buffer, [
    { firstId: 2, count: 6, channels: 0b010 },
    { firstId: 8, count: 1 },
  ])
  const bytes = new ArrayBuffer(64)
  replayWrites(bytes, writes)
  assert.deepEqual([...new Uint32Array(bytes)].slice(0, 8), [2, 6, 0b010, 0, 8, 1, 0b001, 0])
})
