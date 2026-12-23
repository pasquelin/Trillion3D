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
  }
  const lut = device
    .createTexture({
      size: [4, 4, 4],
      dimension: '3d',
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
    .createView()
  const fibre = { lut, sampler: device.createSampler(), components: 0 }
  const newView = () =>
    ({
      drawsTold: Infinity,
      record: { nodes, needed: capacity },
      viewBlock: { buffer: buffer(1024) },
    }) as unknown as Parameters<typeof encodeSampledHair>[3]
  const main = newView()
  return {
    told,
    newView,
    /** The size of the draws' buffer of an image of `needed` samples and the lights each sample draws. */
    image(needed = capacity, view = main) {
      view.record!.needed = needed
      const encoder = device.createCommandEncoder()
      const drawn = encodeSampledHair(rt, device, encoder, view, [0, 0, 0], undefined, fibre)
      return { bytes: drawn.draws.size, draws: drawn.word & 7 }
    },
  }
}

test('the lights drawn for the strands fit the binding of the device: fewer a sample past it, told once', () => {
  const most = hairNodeRoomMost({ maxStorageBufferBindingSize: BINDING })
  // The most samples the binding holds four draws of, one more, those past two and three draws, and the most of all.
  const step = 65536
  const four = Math.floor(BINDING / 48 / step) * step
  for (const [capacity, draws] of [
    [four, 4],
    [four + 1, 3],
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

test('the lights drawn follow the samples of the image, not the buffers a larger one left', () => {
  const strands = sampledStrands(6_000_000)
  assert.equal(strands.image().draws, 1, 'a close view')
  assert.equal(strands.image(1_000_000).draws, 4, 'the camera back: every light again')
})

test('two views past the binding by turns are each told once', () => {
  const strands = sampledStrands(6_000_000)
  const beside = strands.newView()
  for (let image = 0; image < 3; image++) {
    strands.image()
    strands.image(4_000_000, beside)
  }
  assert.equal(strands.told.length, 2)
})

test('a view that goes past the binding and back is told at its fewest lights alone', () => {
  const strands = sampledStrands(6_000_000)
  const draws = [4_000_000, 1_000_000, 4_000_000, 1_000_000, 6_000_000, 4_000_000, 6_000_000].map(
    (needed) => strands.image(needed).draws,
  )
  assert.deepEqual(draws, [2, 4, 2, 4, 1, 2, 1])
  assert.deepEqual(
    strands.told.map((why) => /draw (\d) lights/.exec(why)?.[1]),
    ['2', '1'],
  )
})

test('a sample and its four draws take 48 bytes', () => {
  assert.equal(sampledStrands(65536).image().bytes, 65536 * 48)
})

test('the samples of an image fit the binding of the device', () => {
  const most = hairNodeRoomMost({ maxStorageBufferBindingSize: BINDING })
  assert.ok(most * HAIR_NODE_DATA_BYTES <= BINDING && most > 6_000_000)
  assert.equal(hairNodeRoomMost({ maxStorageBufferBindingSize: 2 ** 32 }), 2 ** 26)
})
