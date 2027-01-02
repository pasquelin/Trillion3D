// The forward raster's groups are the engine's one kept group (`boundGroups`), made with its resources and kept by what they
// name of the image — the view block, the opaque depth, the compacted samples and the strands' targets, the set those come in
// —, never by the record of the image's sources, which is written in place: an image over the same resources makes none, and
// one over targets made again makes the groups that name them alone, over the new views.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { HairNodes } from '../compactionPass.ts'
import { HAIR_RASTER_DEFAULTS } from '../rasterModes.ts'
import type { HairImageTargets } from '../transmittancePass.ts'
import type { HairViewGpu, HairViewRecord } from '../viewGpu.ts'
import { encodeForwardVisibility, forwardPipelines, type Sources } from './forwardPass.ts'
import { forwardLayout } from './forwardMath.ts'
import { ensureForwardResources, forwardSetOf } from './forwardVisibility.ts'
import { boundFor } from '../boundGroup.fixture.ts'
import { compiledThen } from '../../../lighting/deferred/swapIn.fixture.ts'

const size = [256, 128] as const

test("the forward raster's groups are kept by what they name, made again for the targets alone where those move", async () => {
  const limits = { maxBufferSize: 1 << 28, maxStorageBufferBindingSize: 1 << 27 }
  const gpu = fakeDevice({ limits })
  const device = gpu.device as unknown as GPUDevice
  const view = { inputs: { size } } as unknown as HairViewGpu
  const layout = forwardLayout(size, { ...HAIR_RASTER_DEFAULTS, maxTiles: 1024 }, 1 << 27)!
  const forward = forwardSetOf(view, device, layout, 1024).resources!
  const storage = () => device.createBuffer({ size: 64, usage: GPUBufferUsage.STORAGE })
  const image = (format: GPUTextureFormat) =>
    device
      .createTexture({ size: [...size], format, usage: GPUTextureUsage.TEXTURE_BINDING })
      .createView()
  const targetsOf = () =>
    ({
      transmittanceView: image('r32float'),
      hairOnlyDepthView: image('r32float'),
      coverageView: image('r32float'),
    }) as unknown as HairImageTargets
  const nodes = {
    nodeVis: storage(),
    nodeCoord: storage(),
    nodeCounter: storage(),
  } as unknown as HairNodes
  // The record of the image's sources, written in place as the strands' frame writes it.
  const sources: { -readonly [K in keyof Sources]: Sources[K] } = {
    view: device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM }),
    sceneDepth: image('depth32float'),
    nodes,
    targets: targetsOf(),
  }
  const compiled = await compiledThen(device, 'the forward raster', 9, () =>
    forwardPipelines(device),
  )
  /** The commands of the visibility's pass of an image over `sources`. */
  const visibility = () => {
    const pass = device.createCommandEncoder().beginComputePass()
    encodeForwardVisibility(device, pass, compiled, forward, sources, [], [], size)
    pass.end()
    return gpu.computePasses.at(-1)!.commands
  }
  visibility()
  const made = gpu.bindGroups.length
  visibility()
  assert.equal(gpu.bindGroups.length, made, 'an image over the same resources makes no group')
  sources.targets = targetsOf()
  const commands = visibility()
  assert.equal(gpu.bindGroups.length, made + 2, 'the clear and the depth raster alone made again')
  for (const entryPoint of ['forwardClear', 'forwardRaster']) {
    const bound = boundFor(commands, entryPoint)
    assert.ok(bound.includes(sources.targets.transmittanceView), `${entryPoint}: the new targets`)
    assert.ok(bound.includes(sources.targets.coverageView), `${entryPoint}: the new coverage`)
  }
})

test('the samples a smaller image is given room for are its own, not those of the larger one before it', () => {
  const { device } = fakeDevice()
  const view = { inputs: { size, fullCoverage: 1 }, told: new Map() } as unknown as HairViewGpu
  // The buffers a larger image left hold more than the image after it asks.
  const capacity = 131_072
  const given = (needed: number) => {
    const record = { nodes: { capacity }, needed } as unknown as HairViewRecord
    return ensureForwardResources(device as unknown as GPUDevice, view, record, assert.ifError)!
  }
  const large = given(100_000)
  assert.equal(large.paramWords.u[9], 100_000)
  const small = given(1000)
  assert.equal(small.params, large.params, 'the resources of the larger image are kept')
  assert.equal(small.paramWords.u[9], 1000)
})
