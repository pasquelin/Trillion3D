// The pace of a runtime field's build on the page's device (`createVoxelKernel`, `createImagePace`, `pacedChunk`), on a device that runs
// no shader: a chunk an image the page submits, none before it, each after the image's own work on the device ended, sized to the share
// of an image the frame leaves free (`imageShareMs`) of the device and of the page's thread — where it held the device 10 ms a chunk,
// chunk after chunk, whatever the images, then fell to the least chunk for good, its time to its results holding the read-back's
// latency: a chart of seven boxes had its fields in after 34 s (#1598). Where the device times passes a chunk is sized from its pass's
// own time, whatever the read-back took; where it times none, or wrote no timestamp, from the time to its results; a chunk at most
// doubles. A build aborted while its chunk waits for an image ends with the abort's reason and frees what it made. In a session on the
// world's clock the share stands unbounded: a build takes the same images whatever its reads and its thread took.
// Mutants, each red: `await pace.turn(signal)` removed from the kernel's loop (every chunk goes before the first image);
// `standing ? Infinity :` dropped from `imageShareMs`, or `if (shareMs === Infinity) return most` from `pacedChunk` (the world clock's
// build takes other images); the device's part read from the time to the results (`ran ?? came - sent` as `came - sent`: the chunks
// follow the reads); the cap (`Math.min(held, 2 * count)` as `held`); the thread's part left out of the size; an unwritten or reversed
// pair read as a time; the query set left out of what a build frees.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { DISTANCE_FIELD_KERNEL_WORKGROUP as WORKGROUP } from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import type { VoxelJob } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import { createImagePace, createVoxelKernel, imageShareMs, pacedChunk } from './voxelKernel.ts'

installGpuGlobals()

/** The first timestamp of every pass a timing device writes, nanoseconds. */
const BEGIN = 1_000_000_000n

/** The two timestamps a timing device writes for a pass over `voxels` voxels. */
type Stamps = (voxels: number) => readonly [bigint, bigint]

/** The timestamps of a device whose passes take `ns` nanoseconds a voxel. */
function passOf(ns: number): Stamps {
  return (voxels) => [BEGIN, BEGIN + BigInt(voxels * ns)]
}

/** A device that runs no shader: it counts the chunks submitted and what it made that was freed, reads every chunk back at once —
 *  `read` told as each read goes —, and ends the work submitted before a chunk when the test says (`done`). Given `stamps`, it times
 *  passes (`timestamp-query`): the head of each chunk's read-back holds the two timestamps `stamps` gives the voxels it dispatched. */
function device(read = () => {}, stamps?: Stamps) {
  const seen = { submits: 0, destroyed: 0 }
  const working: (() => void)[] = []
  let voxels = 0
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups: (groups: number) => void (voxels = groups * WORKGROUP),
    end() {},
  }
  const destroy = () => void seen.destroyed++
  const gpu = {
    limits: { maxStorageBufferBindingSize: 1 << 28 },
    features: new Set(stamps ? ['timestamp-query'] : []),
    createShaderModule: () => ({}),
    createComputePipelineAsync: async () => ({ getBindGroupLayout: () => ({}) }),
    createBuffer: () => ({
      destroy,
      mapAsync: async () => read(),
      getMappedRange(at: number, size: number) {
        return stamps && at === 0
          ? BigUint64Array.from(stamps(voxels)).buffer
          : new ArrayBuffer(size)
      },
      unmap() {},
    }),
    createQuerySet: () => ({ destroy }),
    createBindGroup: () => ({}),
    createCommandEncoder: () => ({
      beginComputePass: () => pass,
      resolveQuerySet() {},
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

/** What a build on a device timing passes with `stamps`, or none, frees once aborted while its chunk waits for an image. */
async function freedOnAbort(stamps?: Stamps) {
  const { gpu, seen } = device(undefined, stamps)
  const abort = new AbortController()
  const built = createVoxelKernel(
    gpu,
    createImagePace(() => 0),
    abort.signal,
  )(job(WORKGROUP * 128), () => {})
  await settle()
  abort.abort(new Error('gone'))
  await assert.rejects(built, /gone/)
  return seen.destroyed
}

test('a build aborted while its chunk waits for an image ends with the abort’s reason and frees what it made', async () => {
  assert.equal(
    await freedOnAbort(),
    5,
    'the scene, the chunk, the points, the values and the read-back',
  )
  assert.equal(
    await freedOnAbort(passOf(1)),
    7,
    'and where passes are timed, the query set and its resolve',
  )
})

test('a chunk is sized to the share of an image the frame leaves free, twice the last at most: the headroom of the refresh, 1.7 ms at 60 Hz', () => {
  assert.ok(Math.abs(imageShareMs(1000 / 60, 10, false) - 1000 / 600) < 1e-12)
  assert.equal(imageShareMs(null, 10, false), 0, 'the refresh not measured')
  assert.equal(imageShareMs(1000 / 60, 10, true), Infinity, 'a session on the world clock')
  // 64 000 voxels took 10 ms: 2 ms holds 12 800, 200 workgroups.
  assert.equal(pacedChunk(64000, 10, 2, 1 << 20), 200 * WORKGROUP)
  assert.equal(pacedChunk(64000, 10, 0, 1 << 20), 16 * WORKGROUP, 'never under sixteen workgroups')
  assert.equal(pacedChunk(64000, 0.01, 2, 5000), 5000, 'never past the most')
  assert.equal(pacedChunk(64000, 40, Infinity, 5000), 5000, 'the most, an unbounded share')
  // 6 400 voxels took 0.1 ms: 2 ms would hold 128 000, the chunk doubles; a reading of none, under the clock's quantum, too.
  assert.equal(pacedChunk(6400, 0.1, 2, 1 << 20), 200 * WORKGROUP, 'twice the last at most')
  assert.equal(pacedChunk(6400, 0, 2, 1 << 20), 200 * WORKGROUP, 'a reading of none')
  assert.equal(pacedChunk(6400, 0, 0, 1 << 20), 16 * WORKGROUP, 'none, and no share')
})

/** How a build's device and thread behave (`buildOf`). */
interface Machine {
  /** The milliseconds a read-back comes back after it goes. */
  readMs?: number
  /** The device's two timestamps for a pass, where it times passes. */
  stamps?: Stamps
  /** The nanoseconds the page's thread takes a voxel to take a chunk's results. */
  landNs?: number
  /** A session on the world's clock. */
  standing?: boolean
}

/** What a build of `voxels` voxels does at 60 Hz on `machine`, on the test's `clock` (`performance.now`): the voxels of each of its
 *  chunks, and the images it takes. */
async function buildOf(clock: { now: number }, voxels: number, machine: Machine) {
  const { readMs = 1, stamps, landNs = 0, standing = false } = machine
  const { gpu, done } = device(() => void (clock.now += readMs), stamps)
  const pace = createImagePace(() => imageShareMs(1000 / 60, 10, standing))
  const chunks: number[] = []
  let built = false
  const building = createVoxelKernel(gpu, pace)(job(voxels), (_, results) => {
    chunks.push(results.length / 2)
    clock.now += (results.length / 2) * landNs * 1e-6
  })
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
  return { chunks, images }
}

/** `workgroups`, in voxels. */
const groups = (...workgroups: number[]) => workgroups.map((count) => count * WORKGROUP)

test('where the device times passes, a chunk is sized from its pass’s own time, whatever its read-back took', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  // 25 ns a voxel: the share at 60 Hz, 1.67 ms, holds 66 666 voxels, 1041 workgroups.
  const voxels = WORKGROUP * 8192
  const quick = await buildOf(clock, voxels, { readMs: 1, stamps: passOf(25) })
  const slow = await buildOf(clock, voxels, { readMs: 40, stamps: passOf(25) })
  assert.deepEqual(slow, quick, 'one sequence, the reads 1 ms or 40 ms')
  assert.deepEqual(
    quick.chunks.slice(0, 7),
    groups(64, 128, 256, 512, 1024, 1041, 1041),
    'doubling to the share, then held at it',
  )
})

test('a slow device’s chunks take no more of it than the share', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  // 400 ns a voxel: the first chunk takes 1.64 ms, the share holds 4166 voxels, 65 workgroups.
  const { chunks } = await buildOf(clock, WORKGROUP * 1024, { stamps: passOf(400) })
  assert.deepEqual(chunks.slice(0, 3), groups(64, 65, 65))
  assert.ok(
    chunks.every((count) => count * 400e-6 <= 1000 / 600),
    `every pass within 1.67 ms: ${chunks}`,
  )
})

test('a pair the device left unwritten, or whose end reads before its beginning, is no time: the time to the results stands', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  const voxels = WORKGROUP * 1024
  const untimed = await buildOf(clock, voxels, { readMs: 1 })
  // Reads of 1 ms: 4096 voxels hold 6826 in the share, 106 workgroups.
  assert.deepEqual(untimed.chunks.slice(0, 2), groups(64, 106))
  const unwritten = await buildOf(clock, voxels, { readMs: 1, stamps: () => [0n, 0n] })
  const reversed = await buildOf(clock, voxels, { readMs: 1, stamps: () => [BEGIN, BEGIN - 1n] })
  assert.deepEqual(unwritten, untimed, 'unwritten')
  assert.deepEqual(reversed, untimed, 'reversed')
})

test('the page’s thread, which makes a chunk’s points and takes its results, is held to the share too', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  // A device of 1 ns a voxel, a thread of 100 ns: the share holds 16 666 voxels of the thread's, 260 workgroups.
  const { chunks } = await buildOf(clock, WORKGROUP * 2048, { stamps: passOf(1), landNs: 100 })
  assert.deepEqual(chunks.slice(0, 5), groups(64, 128, 256, 260, 260))
})

test('in a session on the world clock a build takes the same images whatever its reads and its thread took; on the wall’s, others', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  const voxels = WORKGROUP * 4096
  const standing = [
    await buildOf(clock, voxels, { readMs: 1, standing: true }),
    await buildOf(clock, voxels, { readMs: 40, standing: true }),
    await buildOf(clock, voxels, { stamps: passOf(400), landNs: 100, standing: true }),
  ]
  assert.deepEqual(
    standing.map(({ images }) => images),
    [2, 2, 2],
    'the first chunk, then the rest in one',
  )
  const wall = [
    await buildOf(clock, voxels, { readMs: 1 }),
    await buildOf(clock, voxels, { readMs: 40 }),
  ]
  assert.ok(
    wall[1].images > wall[0].images,
    `on the wall clock a slow device's build is spread over more images: ${wall[0].images}, ${wall[1].images}`,
  )
})
