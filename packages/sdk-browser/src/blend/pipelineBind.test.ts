import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { surfaceOf } from '../geometry/pages/surface.ts'
import { drawBlendPass } from './draw.ts'
import { BACK, FRONT, TEXTURED, blendPassRuntime, plannedBlend } from './blendPass.fixture.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commandArgs } from '../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import type { Side } from '../../../sdk-core/src/contracts/material.ts'
import { translucentCloudVertex } from './cloudVertex.ts'
import { createSceneLightStore } from '../../../sdk-core/src/scene/light/store.ts'
import type { CloudShadowSet } from '../lighting/atmosphere/cloudShadowRead.ts'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { sunLight } from '../../../sdk-core/src/scene/light/store.fixture.ts'
import type { SceneLight } from '../../../sdk-core/src/scene/light/contracts.ts'

/** An already-bound blend item: only the pipeline sequence is observed here. Every item reads the
 *  one shared group, its clusters from the page cache: items of one pipeline share draws. */
const item = (side: Side, negatif = false, twoSidedPasses = false) => {
  const matrix = new Matrix4()
  if (negatif) matrix.makeScale(-1, 1, 1)
  return { surface: surfaceOf(G.basicSurface({ side, twoSidedPasses })), matrix }
}

function joue(items: ReturnType<typeof item>[]) {
  const gpu = fakeDevice()
  // Bind groups are rebuilt on the first pass, when lighting resources enter the key: the stub
  // gives enough for construction to succeed (`blendPassRuntime`).
  const blendState = plannedBlend(gpu.device, items)
  const rt = blendPassRuntime(gpu.device, blendState)
  drawBlendPass(rt, gpu.device, gpu.device.createCommandEncoder())
  // Each pipeline the pass set, in order; the rank of the RUN whose indirect argument each draw
  // rereads: one run per draw, and the instances of all its entries in sequence.
  const pipelines = gpu.passes.flatMap(({ commands }) =>
    commandArgs(commands, 'setPipeline').map(([pipeline]) => pipeline),
  )
  const draws = gpu.draws.map(({ offset }) => offset! / 16)
  return { pipelines, draws, calls: rt.run.blendDrawCalls, entries: blendState.seeds.length }
}

test('a water with no layer beside it opens no pass of the layers; a pane beside it does', () => {
  const passes = (waters: number) => {
    const gpu = fakeDevice()
    const blendState = plannedBlend(gpu.device, [item(G.FRONT_SIDE), item(G.FRONT_SIDE)])
    const waterItems = blendState.blendGpu.slice(0, waters)
    const rt = blendPassRuntime(gpu.device, Object.assign(blendState, { waterItems }))
    const drawn = drawBlendPass(rt, gpu.device, gpu.device.createCommandEncoder())
    return [drawn, gpu.passes.length > 0, rt.gpu.translucency!.phase]
  }
  assert.deepEqual(passes(2), [false, false, 'idle'])
  assert.deepEqual(passes(1), [true, true, 'drawn'])
})

test('items that set the same pipeline fit in ONE draw', () => {
  // That is the whole lot: five items in a row, one draw order. They all read the same page
  // cache, and their instances follow each other in the expanded list, farthest to nearest.
  const fondu = joue([
    item(G.FRONT_SIDE),
    item(G.FRONT_SIDE),
    item(G.FRONT_SIDE),
    item(G.FRONT_SIDE),
    item(G.FRONT_SIDE),
  ])
  assert.equal(fondu.calls, 1, 'five items, one draw')
  assert.deepEqual(fondu.draws, [0])
  assert.deepEqual(fondu.pipelines, [BACK])

  // Pipeline remains the only break: two faces requested, two runs, and not one more.
  const deuxFaces = joue([item(G.FRONT_SIDE), item(G.BACK_SIDE), item(G.FRONT_SIDE)])
  assert.equal(deuxFaces.calls, 3, 'the pipeline changes twice, hence three runs')
  assert.deepEqual(deuxFaces.pipelines, [BACK, FRONT, BACK])
})

test('two-sided items draw in ONE pass, one entry each, on the pipeline that culls nothing', () => {
  const pages = joue([item(G.DOUBLE_SIDE), item(G.DOUBLE_SIDE), item(G.DOUBLE_SIDE)])
  assert.equal(pages.entries, 3, 'one entry per item')
  assert.equal(pages.calls, 1, 'three entries, one draw')
  assert.deepEqual(pages.pipelines, [TEXTURED])
  assert.equal(joue([item(G.DOUBLE_SIDE), item(G.DOUBLE_SIDE, true)]).entries, 2)
})

test('two-sided items that ask two passes draw back and face in ONE draw, the vertex stage culling for them', () => {
  // The vertex stage culls for them (plan.ts, VERTEX CULL): a mirrored matrix swaps their cull
  // modes, not their pipeline, and the whole row still fits in one draw.
  const pages = joue([item(G.DOUBLE_SIDE, false, true), item(G.DOUBLE_SIDE, false, true)])
  assert.equal(pages.entries, 4, 'two entries per item')
  assert.equal(pages.calls, 1, 'four entries, one draw')
  assert.deepEqual(pages.pipelines, [TEXTURED])
  const renverse = joue([item(G.DOUBLE_SIDE, false, true), item(G.DOUBLE_SIDE, true, true)])
  assert.equal(renverse.calls, 1)
  assert.equal(renverse.entries, 4)
})

test('the translucent cloud shade is the forward light’s map and block, made once an image, the stand-in where that light has none or the project switch is off', () => {
  installGpuGlobals()
  const writes: unknown[] = []
  const device = {
    createTexture: () => ({ createView: () => ({}) }),
    createBuffer: () => ({}),
    createSampler: () => ({}),
    queue: { writeBuffer: (...args: unknown[]) => writes.push(args) },
  } as unknown as GPUDevice
  const store = createSceneLightStore()
  const sun = (id: string, extra: Partial<SceneLight> = {}) =>
    sunLight({ id, intensity: 2, ...extra })
  store.add(sun('sun', { intensity: 6 }))
  store.add(sun('moon', { atmosphereSunIndex: 1 }))
  const rt = {
    run: { frame: 1 },
    lights: { store, lampsOn: true },
    gpu: {},
    vis: { blendPipelines: { reads: { clouds: true, fog: false } } },
    blendState: { cloudShade: true },
  } as unknown as WebgpuPagesRuntime
  const shadeOf = (shadow?: CloudShadowSet) => translucentCloudVertex(rt, device, shadow).shade
  const [mapSun, mapMoon] = [{ sun: true }, { moon: true }] as unknown as [
    GPUTextureView,
    GPUTextureView,
  ]
  const frame = {
    clipFromCamera: new Array(16).fill(0),
    farDepthKm: 5,
    surfaceStrength: 1,
    airStrength: 1,
  }
  const set = {
    maps: [mapSun, mapMoon],
    sampler: {},
    block: {},
    frames: [frame, frame],
    camera: [0, 0, 0],
  } as unknown as CloudShadowSet
  const none = shadeOf(undefined)
  const made = writes.length // the stand-in's own block
  rt.run.frame++
  const first = shadeOf(set)
  assert.equal(first.map, mapSun, 'the brightest directional light, the air’s first')
  assert.notEqual(first, none)
  assert.equal(shadeOf(set), first, 'the pass binds twice an image')
  assert.equal(writes.length, made + 1, 'the block is written once')
  store.set('moon', { forwardShadingPriority: 1 })
  rt.run.frame++
  assert.equal(shadeOf(set).map, mapMoon, 'its priority wins')
  assert.equal(writes.length, made + 2)
  store.set('moon', { forwardShadingPriority: 2, atmosphereSun: false })
  rt.run.frame++
  assert.equal(shadeOf(set), none, 'a light of no map: the stand-in')
  // The project switch off (programs read the clouds for a `cloudFog` surface alone): no shade.
  rt.blendState.cloudShade = false
  rt.run.frame++
  assert.equal(shadeOf(set), none, 'the switch off: the stand-in, whatever the map')
})
