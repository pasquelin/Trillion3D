// The pace of a runtime field's build on the page's device (`createVoxelKernel`, `createImagePace`, `pacedChunk`), on a device that runs
// no shader: a chunk an image the page submits, each after the image's own work ended, sized to the share of an image the frame leaves
// free (`imageShareMs`) of the device and of the page's thread — where every chunk fell to the least, sized from the whole of a chunk's
// time on a device that pays 1.5 ms a chunk whatever its size: a chart's fields in after 33 s (#1598). The device's part is a voxel's
// cost, the slope of its least times from the smallest chunk read to the largest (`marginalMs`), on its passes' own timestamps; where it
// times none or wrote no pair, the thread's part sizes the chunk alone; a chunk at most doubles; on the world's clock, the most a batch
// holds whatever the reads and the thread took. An aborted build ends with the abort's reason and frees what it made.
// Mutants, each red: `await pace.turn(signal)` removed from the kernel's loop (every chunk goes before the first image);
// `standing ? Infinity :` dropped from `imageShareMs`, or `if (shareMs === Infinity) return most` from `pacedChunk` (the world clock's
// build takes other images); the slope as the least a voxel took (the chunks held near the first's); its floor at none, its ceiling at
// the least a voxel took; a size read again taking its last reading; the cap (`Math.min(held, 2 * count)` as `held`); the thread's part
// out of the size; the time to the results read where no pair is; an unwritten or reversed pair read as a time; the query set left out
// of what a build frees.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { DISTANCE_FIELD_KERNEL_WORKGROUP as WORKGROUP } from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import type { VoxelJob } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import {
  createImagePace,
  createVoxelKernel,
  imageShareMs,
  marginalMs,
  noChunkTimes,
  pacedChunk,
  readChunkTime,
} from './voxelKernel.ts'

installGpuGlobals()

/** The first timestamp of every pass a timing device writes, nanoseconds. */
const BEGIN = 1_000_000_000n

/** The two timestamps a timing device writes for a pass over `voxels` voxels. */
type Stamps = (voxels: number) => readonly [bigint, bigint]

/** The timestamps of a device whose passes take `fixedNs` whatever their size, `ns` more a voxel, and `noise(k)` more the k-th read. */
function deviceOf(ns: number, fixedNs = 0, noise: (k: number) => number = () => 0): Stamps {
  let k = 0
  return (voxels) => [BEGIN, BEGIN + BigInt(fixedNs + voxels * ns + noise(k++))]
}

/** A device that times its first pass, `ns` a voxel, and writes `then` for every pass after it. */
function firstTimed(ns: number, then: readonly [bigint, bigint]): Stamps {
  let read = 0
  return (voxels) => (read++ ? then : [BEGIN, BEGIN + BigInt(voxels * ns)])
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
  assert.equal(await freedOnAbort(), 5, 'the scene, chunk, points, values and read-back')
  assert.equal(await freedOnAbort(deviceOf(1)), 7, 'and the query set and its resolve')
})

test('a chunk is sized to the share of an image the frame leaves free, twice the last at most: the headroom of the refresh, 1.7 ms at 60 Hz', () => {
  assert.ok(Math.abs(imageShareMs(1000 / 60, 10, false) - 1000 / 600) < 1e-12)
  assert.equal(imageShareMs(null, 10, false), 0, 'the refresh not measured')
  assert.equal(imageShareMs(1000 / 60, 10, true), Infinity, 'a session on the world clock')
  // A voxel costs 1/6416 ms: 2 ms holds 12 832, 200 whole workgroups.
  assert.equal(pacedChunk(64000, 1 / 6416, 2, 1 << 20), 200 * WORKGROUP)
  assert.equal(pacedChunk(64000, 10 / 64000, 0, 1 << 20), 16 * WORKGROUP, 'never under sixteen')
  assert.equal(pacedChunk(64000, 0.01 / 64000, 2, 5000), 5000, 'never past the most')
  assert.equal(pacedChunk(64000, 40 / 64000, Infinity, 5000), 5000, 'the most, an unbounded share')
  // A voxel costs 0.1 ms over 6 400: 2 ms would hold 128 000, the chunk doubles; a cost of none, under a clock's quantum, too.
  assert.equal(pacedChunk(6400, 0.1 / 6400, 2, 1 << 20), 200 * WORKGROUP, 'twice the last at most')
  assert.equal(pacedChunk(6400, 0, 2, 1 << 20), 200 * WORKGROUP, 'a cost of none')
  assert.equal(pacedChunk(6400, 0, 0, 1 << 20), 16 * WORKGROUP, 'none, and no share')
})

/** `got` within a rounding of `want`. */
const near = (got: number, want: number, what: string) =>
  assert.ok(Math.abs(got - want) < 1e-12, `${what}: ${got}, not ${want}`)

test('a voxel’s cost to the device is the slope of its least times from the smallest chunk to the largest, never below none nor above the least a voxel took', () => {
  const times = noChunkTimes()
  readChunkTime(times, 4096, 1.6)
  near(marginalMs(times), 1.6 / 4096, 'one size: the whole of its time as its voxels’')
  readChunkTime(times, 8192, 1.7)
  near(marginalMs(times), 0.1 / 4096, 'two sizes: their slope')
  readChunkTime(times, 8192, 1.9)
  near(marginalMs(times), 0.1 / 4096, 'a size read again keeps its least')
  readChunkTime(times, 2048, 1.8)
  assert.equal(marginalMs(times), 0, 'a time falling as the voxels grow: none')
  readChunkTime(times, 1024, 0.2)
  near(marginalMs(times), 0.2 / 1024, 'never above the least a voxel took')
})

/** How a build's device and thread behave (`buildOf`): the milliseconds a read-back comes back after it goes, the device's two
 *  timestamps for a pass where it times passes, the nanoseconds the page's thread takes a voxel to take a chunk's results, and
 *  whether the session is on the world's clock. */
interface Machine {
  readMs?: number
  stamps?: Stamps
  landNs?: number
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

test('a device that pays a part of its time whatever a chunk’s size has its chunks sized from a voxel’s cost, whatever its read-back took', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  // 1.5 ms a chunk, 25 ns a voxel, its 7th reading 0.4 ms high: the share at 60 Hz, 1.67 ms, holds 66 666 voxels of a voxel's cost,
  // 1041 workgroups. The first chunk's whole time as its voxels' sizes the second, then the slope, doubling to the share.
  const stamps = () => deviceOf(25, 1_500_000, (k) => (k === 6 ? 400_000 : 0))
  const voxels = WORKGROUP * 8192
  const quick = await buildOf(clock, voxels, { readMs: 1, stamps: stamps() })
  const slow = await buildOf(clock, voxels, { readMs: 40, stamps: stamps() })
  assert.deepEqual(slow, quick, 'one sequence, the reads 1 ms or 40 ms')
  assert.deepEqual(quick.chunks.slice(0, 8), groups(64, 66, 132, 264, 528, 1041, 1041, 1041))
})

test('a slow device’s chunks take no more of it than the share', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  // 400 ns a voxel and nothing a chunk: the first takes 1.64 ms, the share holds 4166 voxels, 65 workgroups.
  const { chunks } = await buildOf(clock, WORKGROUP * 1024, { stamps: deviceOf(400) })
  assert.deepEqual(chunks.slice(0, 3), groups(64, 65, 65))
  assert.ok(
    chunks.every((count) => count * 400e-6 <= 1000 / 600),
    `every pass within 1.67 ms: ${chunks}`,
  )
})

test('a reading high by its scatter neither holds the chunks small for good nor lets them run away', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  // 2.5 ms a chunk, past the share, and 25 ns a voxel; every other reading 0.4 ms high.
  const voxels = WORKGROUP * 8192
  const highEven = deviceOf(25, 2_500_000, (k) => (k % 2 ? 0 : 400_000))
  const highOdd = deviceOf(25, 2_500_000, (k) => (k % 2 ? 400_000 : 0))
  const even = await buildOf(clock, voxels, { stamps: highEven })
  const odd = await buildOf(clock, voxels, { stamps: highOdd })
  assert.deepEqual(even.chunks.slice(0, 9), groups(64, 35, 70, 127, 254, 486, 972, 822, 822))
  assert.ok(even.chunks.every((count) => count * 25e-6 <= 1000 / 600))
  assert.deepEqual(odd.chunks.slice(0, 3), groups(64, 40, 80), 'a slope falling with the voxels')
})

test('a pair the device left unwritten, or whose end reads before its beginning, is no reading of it', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  // The first pass timed, 400 ns a voxel: the share holds 4166 voxels, 65 workgroups, and no later pair moves it.
  const voxels = WORKGROUP * 1024
  const unwritten = await buildOf(clock, voxels, { stamps: firstTimed(400, [0n, 0n]) })
  const reversed = await buildOf(clock, voxels, { stamps: firstTimed(400, [BEGIN, BEGIN - 1n]) })
  assert.deepEqual(unwritten.chunks.slice(0, 3), groups(64, 65, 65), 'unwritten')
  assert.deepEqual(reversed.chunks, unwritten.chunks, 'reversed')
})

test('the page’s thread, which makes a chunk’s points and takes its results, holds the chunk to the share, the device timed or not', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  // A thread of 100 ns a voxel: the share holds 16 666 voxels of it, 260 workgroups; a device of 1 ns a voxel, more.
  const voxels = WORKGROUP * 2048
  const timed = await buildOf(clock, voxels, { stamps: deviceOf(1), landNs: 100 })
  const quick = await buildOf(clock, voxels, { readMs: 1, landNs: 100 })
  const slow = await buildOf(clock, voxels, { readMs: 40, landNs: 100 })
  assert.deepEqual(timed.chunks.slice(0, 5), groups(64, 128, 256, 260, 260))
  assert.deepEqual(quick, timed, 'a device that times nothing, its reads of 1 ms')
  assert.deepEqual(slow, timed, 'or of 40 ms: its time to the results sizes nothing')
})

test('in a session on the world clock a build takes the same images whatever its reads and its thread took; on the wall’s, others', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  const voxels = WORKGROUP * 4096
  const standing = [
    await buildOf(clock, voxels, { readMs: 1, standing: true }),
    await buildOf(clock, voxels, { readMs: 40, standing: true }),
    await buildOf(clock, voxels, { stamps: deviceOf(400), landNs: 100, standing: true }),
  ]
  const counts = standing.map(({ images }) => images)
  assert.deepEqual(counts, [2, 2, 2], 'the first chunk, then the rest in one')
  // On the wall's clock a slower thread's build is spread over more images.
  const quick = await buildOf(clock, voxels, { landNs: 0 })
  const slow = await buildOf(clock, voxels, { landNs: 1000 })
  assert.ok(slow.images > quick.images, `${quick.images}, ${slow.images}`)
})
