// The pace of a runtime field's build on the page's device (`createVoxelKernel`, `createImagePace`, `pacedChunk`), on a device that runs
// no shader: a chunk an image the page submits, none before it, each after the image's own work on the device ended, sized to the share
// of an image the frame leaves free (`imageShareMs`) — where it held the device 10 ms a chunk, chunk after chunk, whatever the images. A
// build aborted while its chunk waits for an image ends with the abort's reason and frees its buffers. In a session on the world's
// clock the share stands unbounded: a build takes the same images whatever its reads took (#1598).
// Mutants: `await pace.turn(signal)` removed from the kernel's loop, red: every chunk goes before the first image; `standing ? Infinity :`
// dropped from `imageShareMs`, red: the slow device's build takes other images.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { DISTANCE_FIELD_KERNEL_WORKGROUP as WORKGROUP } from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import type { VoxelJob } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import { createImagePace, createVoxelKernel, imageShareMs, pacedChunk } from './voxelKernel.ts'

installGpuGlobals()

/** A device that runs no shader: it counts the chunks submitted and the buffers freed, reads every chunk back at once — `read` told as
 *  each read goes —, and ends the work submitted before a chunk when the test says (`done`). */
function device(read = () => {}) {
  const seen = { submits: 0, destroyed: 0 }
  const working: (() => void)[] = []
  const pass = { setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {} }
  const gpu = {
    limits: { maxStorageBufferBindingSize: 1 << 28 },
    createShaderModule: () => ({}),
    createComputePipelineAsync: async () => ({ getBindGroupLayout: () => ({}) }),
    createBuffer: () => ({
      destroy: () => void seen.destroyed++,
      mapAsync: async () => read(),
      getMappedRange: (_at: number, size: number) => new ArrayBuffer(size),
      unmap() {},
    }),
    createBindGroup: () => ({}),
    createCommandEncoder: () => ({
      beginComputePass: () => pass,
      copyBufferToBuffer() {},
      finish: () => ({}),
    }),
    queue: {
      writeBuffer() {},
      submit: () => void seen.submits++,
      onSubmittedWorkDone: () => new Promise<void>((done) => working.push(done)),
    },
  }
  const done = () => working.splice(0).forEach((end) => end())
  return { gpu: gpu as unknown as GPUDevice, seen, done }
}

/** A job of `count` voxels whose points are none of the test's concern. */
const job = (count: number) =>
  ({ words: new Uint32Array(4), doubt: 0, mips: [], count, fill() {} }) as unknown as VoxelJob

/** Lets every promise the kernel waits on that can go, go. */
const settle = () => new Promise((resolve) => setImmediate(resolve))

test('a build takes one chunk an image the page submits, none before it, each once the image’s own work ended', async () => {
  const { gpu, seen, done } = device()
  // No share given: after its first chunk of 64 workgroups, the least, 16, an image.
  const pace = createImagePace(() => 0)
  const landed: number[] = []
  const built = createVoxelKernel(gpu, pace)(job(WORKGROUP * (64 + 3 * 16)), (first) =>
    landed.push(first),
  )
  await settle()
  done()
  await settle()
  assert.equal(seen.submits, 0, 'none before an image')
  for (let image = 1; image <= 4; image++) {
    pace.submitted()
    await settle()
    assert.equal(seen.submits, image - 1, `image ${image}: the image's work not ended yet`)
    done()
    await settle()
    assert.equal(seen.submits, image, `image ${image}`)
  }
  await built
  assert.deepEqual(
    landed,
    [0, 64, 80, 96].map((workgroups) => workgroups * WORKGROUP),
  )
})

test('a build aborted while its chunk waits for an image ends with the abort’s reason and frees its buffers', async () => {
  const { gpu, seen } = device()
  const abort = new AbortController()
  const built = createVoxelKernel(
    gpu,
    createImagePace(() => 0),
    abort.signal,
  )(job(WORKGROUP * 128), () => {})
  await settle()
  abort.abort(new Error('gone'))
  await assert.rejects(built, /gone/)
  assert.equal(seen.destroyed, 5, 'the scene, the chunk, the points, the values and the read-back')
})

test('a chunk is sized to the share of an image the frame leaves free: the headroom of the refresh, 1.7 ms at 60 Hz', () => {
  assert.ok(Math.abs(imageShareMs(1000 / 60, 10, false) - 1000 / 600) < 1e-12)
  assert.equal(imageShareMs(null, 10, false), 0, 'the refresh not measured')
  assert.equal(imageShareMs(1000 / 60, 10, true), Infinity, 'a session on the world clock')
  // 64 000 voxels took 10 ms: 2 ms holds 12 800, 200 workgroups.
  assert.equal(pacedChunk(64000, 10, 2, 1 << 20), 200 * WORKGROUP)
  assert.equal(pacedChunk(64000, 10, 0, 1 << 20), 16 * WORKGROUP, 'never under sixteen workgroups')
  assert.equal(pacedChunk(64000, 0.01, 2, 5000), 5000, 'never past the most')
  assert.equal(pacedChunk(64000, 40, Infinity, 5000), 5000, 'the most, an unbounded share')
})

/** The images a build of `voxels` voxels takes on a device whose reads come back `readMs` after they go, on the test's `clock`, at
 *  60 Hz, in a session on the world's clock (`standing`) or on the wall's. */
async function imagesToBuild(
  clock: { now: number },
  voxels: number,
  readMs: number,
  standing: boolean,
) {
  const { gpu, done } = device(() => void (clock.now += readMs))
  const pace = createImagePace(() => imageShareMs(1000 / 60, 10, standing))
  let built = false
  const building = createVoxelKernel(gpu, pace)(job(voxels), () => {})
  void building.then(() => (built = true))
  await settle()
  let images = 0
  for (; !built && images < 4096; images++) {
    pace.submitted()
    await settle()
    done()
    await settle()
  }
  await building
  return images
}

test('in a session on the world clock a build takes the same images whatever its reads took; on the wall’s, others', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  const voxels = WORKGROUP * 4096
  const [fast, slow] = [
    await imagesToBuild(clock, voxels, 1, true),
    await imagesToBuild(clock, voxels, 40, true),
  ]
  assert.equal(slow, fast, 'one count of images, the reads 1 ms or 40 ms')
  assert.equal(fast, 2, 'the first chunk, then the rest in one')
  const wall = [
    await imagesToBuild(clock, voxels, 1, false),
    await imagesToBuild(clock, voxels, 40, false),
  ]
  assert.ok(
    wall[1] > wall[0],
    `on the wall clock a slow device's build is spread over more images: ${wall}`,
  )
})
