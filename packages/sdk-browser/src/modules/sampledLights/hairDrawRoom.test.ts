// The room of the strands' samples and of the lights drawn for each, on a device that binds 128 MiB of a storage buffer, WebGPU's
// default: however many samples an image has, no buffer passes the binding (#1722) — a sample draws fewer lights past it, and the
// samples past the binding hold none —, and what is cut is told once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { NO_OVERRIDES } from '../../frame/backend/state/viewOverrides.ts'
import { HAIR_NODE_DATA_BYTES, hairNodeRoomMost } from '../hair/kit.fixture.ts'
import { encodeSampledHair } from './hairFrame.ts'

const BINDING = 128 * 2 ** 20

/** The strands of `capacity` samples lit by a session's sampled lighting, on a device of that binding. */
function sampledStrands(capacity: number) {
  const { device } = fakeDevice()
  Object.assign(device.limits, { maxStorageBufferBindingSize: BINDING })
  const buffer = (size = 256) =>
    device.createBuffer({
      size,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.UNIFORM | GPUBufferUsage.INDIRECT,
    })
  const told: string[] = []
  const rt = {
    context: { sampledLights: true, freezeTemporalSequences: true },
    diag: { diagnosticFailure: (_: string, error: Error) => void told.push(error.message) },
    run: { gate: { resourcesChanged() {} } },
    lights: { buffer: buffer(4096), store: { unlit: true } },
    views: { active: { overrides: NO_OVERRIDES } },
    vis: {},
    gpu: { deferred: { placeholders: { tiles: buffer() } } },
  } as unknown as WebgpuPagesRuntime
  const nodes = {
    capacity,
    nodeCoord: buffer(capacity * 4),
    nodeData: buffer(capacity * HAIR_NODE_DATA_BYTES),
    nodeCounter: buffer(),
    nodeArgs: buffer(),
  } as unknown as Parameters<typeof encodeSampledHair>[3]
  const lut = device
    .createTexture({
      size: [4, 4, 4],
      dimension: '3d',
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  const fibre = { lut, sampler: device.createSampler(), components: 0 }
  const view = buffer(1024)
  return {
    told,
    /** The size of the draws' buffer of an image and the lights each sample draws. */
    image() {
      const encoder = device.createCommandEncoder()
      const drawn = encodeSampledHair(rt, device, encoder, nodes, view, [0, 0, 0], undefined, fibre)
      return { bytes: drawn.draws.size, draws: drawn.word & 7 }
    },
  }
}

test('the lights drawn for the strands fit the binding of the device: fewer a sample past it, told once', () => {
  const most = hairNodeRoomMost({ maxStorageBufferBindingSize: BINDING })
  // The most samples the binding holds four draws of, one step past them, those past two and three draws, and the most of all.
  const four = BINDING / 48
  for (const [capacity, draws] of [
    [Math.floor(four), 4],
    [Math.ceil(four), 3],
    [4_000_000, 2],
    [6_000_000, 1],
    [most, 1],
  ] as const) {
    const strands = sampledStrands(capacity)
    const image = strands.image()
    assert.equal(image.draws, draws, `${capacity} samples`)
    assert.ok(image.bytes <= BINDING, `${capacity} samples: ${image.bytes} bytes`)
    strands.image()
    assert.equal(strands.told.length, draws < 4 ? 1 : 0, 'told once')
  }
})

test('a sample and its four draws take 48 bytes', () => {
  assert.equal(sampledStrands(65536).image().bytes, 65536 * 48)
})

test('the samples of an image fit the binding of the device', () => {
  const most = hairNodeRoomMost({ maxStorageBufferBindingSize: BINDING })
  assert.ok(most * HAIR_NODE_DATA_BYTES <= BINDING && most > 6_000_000)
  assert.equal(hairNodeRoomMost({ maxStorageBufferBindingSize: 2 ** 32 }), 2 ** 26)
})
