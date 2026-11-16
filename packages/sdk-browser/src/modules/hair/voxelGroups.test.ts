// The voxelization's groups are kept while what they name stays (`boundGroups`): the bounds of the instances are made again
// when their count changes (`createHairBounds`), and the pass that marks the instances' pages valid then binds the new bounds'
// buffers — where its group, kept under a fixed name, went on binding those of the bounds made for the count before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { PassCommands } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { createHairBounds } from './boundsPass.ts'
import type { HairVoxelSettings } from './inputs.ts'
import {
  createHairVoxelState,
  encodeHairVoxels,
  type HairVoxelFrame,
  type HairVoxelState,
} from './voxelPass.ts'

/** A volume of pages of 8 voxels a side, its page index found on the GPU, no opaque surface injected. */
const settings = {
  worldSize: 0.01,
  pageResolution: 8,
  pageCountPerDim: 2,
  aabbScale: 1,
  adaptive: false,
  gpuDriven: true,
  invalidateEmptyPageIndex: false,
  injectOpaqueDepth: false,
  minPageIndexResolution: 1,
  maxPageIndexResolution: 8,
  correctionSpeed: 0,
  correctionThreshold: 0,
  biasCount: 0,
  markCount: 0,
} as unknown as HairVoxelSettings

/** One macro group that voxelizes, a box of 10 cm a side. */
const macroGroups = [
  { supportsVoxelization: true, bounds: { box: [0, 0, 0, 0.1, 0.1, 0.1] } },
] as unknown as HairVoxelFrame['macroGroups']

const fail = (error: unknown) => {
  throw error
}

/** The buffers `group` binds, in the order of its entries. */
const buffersOf = (group: unknown) =>
  [...(group as GPUBindGroupDescriptor).entries].map(
    (entry) => (entry.resource as GPUBufferBinding).buffer,
  )

/** The buffers of the group set for the pipeline of `entryPoint` in a compute pass's `commands`. */
function boundFor(commands: PassCommands, entryPoint: string) {
  let current: string | undefined
  for (const [name, args] of commands)
    if (name === 'setPipeline') current = (args[0] as { entryPoint?: string }).entryPoint
    else if (name === 'setBindGroup' && current === entryPoint) return buffersOf(args[1])
  return assert.fail(`no group set for ${entryPoint}`)
}

test("after the instances' count changed, the pass that marks their pages valid binds the bounds made for that count", async () => {
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const state = createHairVoxelState()
  const viewBuffer = device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM })
  /** The bounds of `count` instances, each registered, the one macro group listed. */
  const boundsOf = (count: number) => {
    const bounds = createHairBounds(device, count, false)
    bounds.update.entryCount = 1
    bounds.update.registeredCount = count
    return bounds
  }
  /** The commands of the voxelization's pass of an image over `bounds`, once its pipelines compiled. */
  async function voxelized(voxels: HairVoxelState, bounds: ReturnType<typeof boundsOf>) {
    const frame: HairVoxelFrame = {
      settings,
      macroGroups,
      bounds,
      instances: [],
      eye: [0, 0, 0],
      viewBuffer,
      depthView: {} as GPUTextureView,
      fail,
    }
    for (let round = 0; round < 8; round++) {
      if (encodeHairVoxels(device, device.createCommandEncoder(), voxels, frame))
        return gpu.computePasses.at(-1)!.commands
      await pipelinesSettled(device)
      await new Promise((resolve) => setImmediate(resolve))
    }
    return assert.fail('the voxelization never compiled')
  }
  const before = boundsOf(2)
  const first = boundFor(await voxelized(state, before), 'hairVoxelMarkValid')
  assert.ok(first.includes(before.groupAabb), 'the first image binds the bounds it was given')
  const after = boundsOf(5)
  const bound = boundFor(await voxelized(state, after), 'hairVoxelMarkValid')
  for (const name of ['groupAabb', 'entries', 'registered'] as const) {
    assert.ok(bound.includes(after[name]), `the new bounds' ${name} bound`)
    assert.ok(!bound.includes(before[name]), `the old bounds' ${name} no more`)
  }
})
