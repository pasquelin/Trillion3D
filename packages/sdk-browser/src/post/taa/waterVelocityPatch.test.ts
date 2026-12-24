// The thin water's patch of the vectors: over the tiles its passes listed, dispatched from their list, or over the whole view; the
// program over the tiles compiled by a page that draws water alone (`askWaterVelocity`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { NO_WPO } from '../../materials/graph/wpoProgram.ts'
import { taaInputs } from './frame.fixture.ts'
import { askVelocityProgram, createVelocity, velocityProgram } from './velocity.ts'

test('a page that draws no water compiles nothing of its patch over the tiles', async () => {
  const { device, computePipelines } = fakeDevice()
  const made = () =>
    computePipelines.filter(({ compute }) => compute.entryPoint === 'waterTileVelocity').length
  void askVelocityProgram(device, false)
  void askVelocityProgram(device, true)
  await pipelinesSettled(device)
  assert.equal(made(), 0)
  void velocityProgram(device, NO_WPO).waterTiles().ask()
  await pipelinesSettled(device)
  assert.equal(made(), 1)
})

test("the water's vectors are patched on its listed tiles, or over the view, and the images share one group", async () => {
  const { device, bindGroups } = fakeDevice()
  const velocity = createVelocity(device)
  velocity.ensure(64, 40)
  void askVelocityProgram(device, false)
  void velocityProgram(device, NO_WPO).waterTiles().ask()
  await pipelinesSettled(device)
  const buffer = (usage: number) => device.createBuffer({ size: 256, usage })
  const depth = device
    .createTexture({
      size: [64, 40],
      format: 'depth32float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  const tiles = {
    tileList: buffer(GPUBufferUsage.STORAGE),
    tileArgs: buffer(GPUBufferUsage.STORAGE),
    tileDispatch: buffer(GPUBufferUsage.INDIRECT),
  }
  const inputs = taaInputs()
  /** What the patch of an image runs: its program, then its groups or the buffer that counts them. */
  const patched = (listed: boolean) => {
    const encoder = device.createCommandEncoder()
    velocity.encode(encoder, inputs, [64, 40], false)
    const ran: unknown[] = [],
      begin = encoder.beginComputePass.bind(encoder)
    encoder.beginComputePass = (asked) => {
      const pass = begin(asked)
      const { setPipeline, dispatchWorkgroups, dispatchWorkgroupsIndirect } = pass
      return Object.assign(pass, {
        setPipeline(next: GPUComputePipeline) {
          ran.push((next as unknown as { entryPoint: string }).entryPoint)
          setPipeline.call(pass, next)
        },
        dispatchWorkgroups(x: number, y?: number, z?: number) {
          ran.push([x, y])
          dispatchWorkgroups.call(pass, x, y, z)
        },
        dispatchWorkgroupsIndirect(from: GPUBuffer, at: number) {
          ran.push(from)
          dispatchWorkgroupsIndirect.call(pass, from, at)
        },
      })
    }
    const steps = new ComputeRun().begin(encoder)
    velocity.encodeWater(steps, depth, tiles, listed)
    steps.end()
    return ran
  }
  assert.deepEqual(patched(true), ['waterTileVelocity', tiles.tileDispatch])
  const groups = bindGroups.length
  assert.deepEqual(patched(true), ['waterTileVelocity', tiles.tileDispatch])
  assert.deepEqual(patched(false), ['waterVelocity', [8, 5]])
  assert.equal(bindGroups.length, groups, 'a second image makes no group')
})
