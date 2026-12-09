// The voxelization's groups are kept while what they name stays (`boundGroups`): the bounds of the instances are made again
// when their count changes (`createHairBounds`), and the pass that marks the instances' pages valid then binds the new bounds'
// buffers — where its group, kept under a fixed name, went on binding those of the bounds made for the count before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { PassCommands } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { createHairBounds } from './boundsPass.ts'
import {
  createHairVoxelState,
  encodeHairVoxels,
  type HairVoxelFrame,
  type HairVoxelState,
} from './voxelPass.ts'
import { macroGroups, settings } from './voxelFrame.fixture.ts'
import { boundFor } from './boundGroup.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

const fail = (error: unknown) => {
  throw error
}

/** The buffers the group set for the pipeline of `entryPoint` in `commands` binds, in order. */
const buffersFor = (commands: PassCommands, entryPoint: string) =>
  boundFor(commands, entryPoint).map((resource) => (resource as GPUBufferBinding).buffer)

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
      await turns(1)
    }
    return assert.fail('the voxelization never compiled')
  }
  const before = boundsOf(2)
  const first = buffersFor(await voxelized(state, before), 'hairVoxelMarkValid')
  assert.ok(first.includes(before.groupAabb), 'the first image binds the bounds it was given')
  const after = boundsOf(5)
  const bound = buffersFor(await voxelized(state, after), 'hairVoxelMarkValid')
  for (const name of ['groupAabb', 'entries', 'registered'] as const) {
    assert.ok(bound.includes(after[name]), `the new bounds' ${name} bound`)
    assert.ok(!bound.includes(before[name]), `the old bounds' ${name} no more`)
  }
})
