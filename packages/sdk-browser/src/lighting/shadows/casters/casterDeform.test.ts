// The shadow casters a decode lists because their vertices move are deformed right after it, in the
// shadow raster's own pass, from the casters' decoded clusters and list (`encodeCasterDecode`,
// `encodeDeformedCasters`): each shadow view picks its own level of detail, and a cluster the
// camera's passes never deformed would cast nothing, or an old pose. The camera's deformation still
// binds its own clusters, and neither makes a group in a steady image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { dispatchedEntries } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import * as deformationCode from '../../../deformation/deformationCode.ts'
import { DEFORMATION_BINDING } from '../../../deformation/computeWgsl.ts'
import { DEFORM } from '../../../visibility/decode/contract.ts'
import { RASTER_PASS_MAIN, RASTER_PASS_POST } from '../../../visibility/raster/contract.ts'
import {
  bindCasterInputs,
  encodeCasterDecode,
  ensureCasterFeed,
  prepareCasterDecode,
} from './casterFeed.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'

type Group = { entries: Array<{ binding: number; resource: { buffer?: GPUBuffer } }> }

/** A session whose deformation runs, its casters held for a few candidates, on a fake device. */
async function deformingSession() {
  const gpu = fakeDevice()
  const { device } = gpu
  await prepareCasterDecode(device)
  const buffer = (usage = 0) =>
    device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE | usage })
  // The normal atlas: a view of an unfilterable 2D array, as the stage's layout declares it.
  const normals = device
    .createTexture({ size: [1, 1, 1], format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING })
    .createView({ dimension: '2d-array' })
  const deformation = { any: true }
  const rt = {
    lights: {},
    gpu: { cache: { buffer: buffer() } },
    run: { frame: 5, gpuSelection: { info: buffer() } },
    rootWorlds: { worlds: buffer() },
    vis: {
      ...{ concatPos: buffer(), concatNrm: normals, concatUv: buffer(), pageTable: buffer() },
      // The camera's work buffer, which its deformation reads its dispatch from.
      gpuBins: { workBuffer: buffer(GPUBufferUsage.INDIRECT) },
      placementGpu: { buffer: buffer(), outputs: buffer(), fades: buffer() },
      deformation,
      deformationCode,
      deformationCompute: await deformationCode.createDeformationCompute(device),
    },
  } as unknown as WebgpuPagesRuntime
  const feed = ensureCasterFeed(rt, device, 8)
  assert.ok(bindCasterInputs(rt, feed))
  return { gpu, rt, feed, deformation }
}

/** The group and the arguments' buffer of each indirect dispatch `commands` hold, in order. */
function indirectDispatches(commands: Array<[string, unknown[]]>) {
  let group: Group | undefined
  const found: Array<{ group: Group; buffer: unknown; offset: unknown }> = []
  for (const [name, args] of commands) {
    if (name === 'setBindGroup') group = args[1] as Group
    if (name === 'dispatchWorkgroupsIndirect')
      found.push({ group: group!, buffer: args[0], offset: args[1] })
  }
  return found
}

/** The buffer `group` binds at `binding`. */
const boundAt = (group: Group, binding: number) =>
  group.entries.find((entry) => entry.binding === binding)?.resource.buffer

test('each decode of the shadow casters is followed by their deformation, from their own list', async () => {
  const { gpu, rt, feed } = await deformingSession()
  const encoder = gpu.device.createCommandEncoder()
  const pass = encoder.beginComputePass()
  encodeCasterDecode(rt, pass, feed, RASTER_PASS_MAIN)
  encodeCasterDecode(rt, pass, feed, RASTER_PASS_POST)
  pass.end()
  const decode = ['decodePlan', 'decode', 'deformPlan', 'deformListed']
  assert.deepEqual(dispatchedEntries(gpu.dispatches), [...decode, ...decode])
  const deformed = indirectDispatches(gpu.computePasses[0].commands).filter(
    ({ buffer }) => buffer === feed.work,
  )
  assert.equal(deformed.length, 2, 'the main pass’s casters, then the post pass’s')
  for (const { group, offset } of deformed) {
    assert.equal(offset, (DEFORM.at + DEFORM.groups) * 4, 'the dispatch the decode’s plan wrote')
    assert.equal(boundAt(group, DEFORMATION_BINDING.pages), feed.pages)
    assert.equal(boundAt(group, DEFORMATION_BINDING.list), feed.work)
    assert.equal(boundAt(group, DEFORMATION_BINDING.positions), rt.vis.concatPos)
  }
})

test('the camera’s deformation binds its own clusters, and a steady image makes no group', async () => {
  const { gpu, rt, feed } = await deformingSession()
  const image = (frame: number) => {
    rt.run.frame = frame
    const encoder = gpu.device.createCommandEncoder()
    const run = new ComputeRun().begin(encoder)
    deformationCode.encodeDeformedClusters(rt, run)
    run.end()
    const pass = encoder.beginComputePass()
    encodeCasterDecode(rt, pass, feed, RASTER_PASS_MAIN)
    encodeCasterDecode(rt, pass, feed, RASTER_PASS_POST)
    pass.end()
  }
  image(5)
  const groups = gpu.bindGroups.length,
    writes = gpu.writes.length
  image(6)
  assert.equal(gpu.bindGroups.length, groups, 'the camera’s group and the casters’ are held')
  const camera = indirectDispatches(gpu.computePasses.at(-2)!.commands)[0]
  assert.equal(camera.buffer, rt.vis.gpuBins!.workBuffer)
  assert.equal(boundAt(camera.group, DEFORMATION_BINDING.pages), rt.vis.pageTable)
  // The image tag the three dispatches read, sent once: the image number plus one, so a zeroed
  // result block never reads as written (`tagOf`, 257c226d3c).
  const sent = gpu.writes.slice(writes).filter(({ buffer }) => buffer.label.includes('deformation'))
  assert.deepEqual(
    sent.map(({ data }) => Array.from(data as ArrayLike<number>)),
    [[7, 0]],
  )
})

test('the casters of a session that deforms nothing are decoded alone', async () => {
  const { gpu, rt, feed, deformation } = await deformingSession()
  deformation.any = false
  const pass = gpu.device.createCommandEncoder().beginComputePass()
  encodeCasterDecode(rt, pass, feed, RASTER_PASS_MAIN)
  pass.end()
  assert.deepEqual(dispatchedEntries(gpu.dispatches), ['decodePlan', 'decode', 'deformPlan'])
})
