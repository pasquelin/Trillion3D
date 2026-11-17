// The pace of a runtime field's build on the page's device (`createVoxelKernel`, `createImagePace`, `pacedChunk`), on a device that runs
// no shader: a chunk sent each image the page submits, sized to the share of an image the frame leaves free (`imageShareMs`) of the
// device and of the page's thread — where every chunk fell to the least, sized from the whole of a chunk's time on a device that pays
// 1.5 ms a chunk whatever its size: a chart's fields in after 33 s (#1598). The device's part is what its voxels cost past that part, on
// its passes' own timestamps (`deviceVoxels`, `voxelKernelKnee.test.ts`); where it times none or wrote no pair, the thread's part sizes
// the chunk alone; a chunk is twice the largest landed at most; on the world's clock, the most a batch holds whatever the reads and the
// thread took. A chunk's points are the job's own, made in the plan's worker, written from its first voxel. An aborted build ends with
// the abort's reason and frees what it made. Chunks in flight: `voxelKernelFlight.test.ts`.
// Mutants, each red: `standing ? Infinity :` dropped from `imageShareMs`, or `if (shareMs === Infinity) return most` from `pacedChunk`
// (the world clock's build takes other images); the cap (`Math.min(held, 2 * count)` as `held`); the thread's part out of the size; the
// time to the results read where no pair is; an unwritten or reversed pair read as a time; the query set left out of what a build frees;
// `job.points, 4 * first,` as `job.points, 0,`.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createImagePace, createVoxelKernel, imageShareMs } from './voxelKernel.ts'
import { pacedChunk } from './voxelChunks.ts'
import {
  BEGIN,
  buildOf,
  deviceOf,
  device,
  firstTimed,
  groups,
  job,
  settle,
  type Stamps,
} from './voxelKernel.fixture.ts'
import { DISTANCE_FIELD_KERNEL_WORKGROUP as WORKGROUP } from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'

test('a build sends one chunk an image the page submits, none before it, its points the job’s as they are, and lands each in order the image after', async () => {
  const { gpu, seen } = device()
  // A share of none, a headroom of none: after its first chunk of 64 workgroups, the least, 16, an image.
  const pace = createImagePace(() => 0)
  const landed: number[] = []
  const measured = job(WORKGROUP * (64 + 3 * 16))
  const built = createVoxelKernel(gpu, pace)(measured, (first) => landed.push(first))
  await settle()
  assert.equal(seen.submits, 0, 'none before an image')
  for (let image = 1; image <= 5; image++) {
    pace.submitted()
    await settle()
    assert.equal(seen.submits, Math.min(image, 4), `image ${image}`)
    assert.equal(landed.length, image - 1, `image ${image}: the last one's results land the next`)
  }
  await built
  assert.deepEqual(
    landed,
    [0, 64, 80, 96].map((workgroups) => workgroups * WORKGROUP),
  )
  // Each chunk's points written from the job's own, at its first voxel, four floats a voxel: none made on the page's thread.
  assert.deepEqual(
    seen.points.map(([points, first, floats]) => [points === measured.points, first, floats]),
    [
      [0, 64],
      [64, 16],
      [80, 16],
      [96, 16],
    ].map(([first, count]) => [true, 4 * WORKGROUP * first, 4 * WORKGROUP * count]),
  )
})

/** What a build on a device timing passes with `stamps`, or none, frees once aborted while its chunk waits for an image. */
async function freedOnAbort(stamps?: Stamps) {
  const { gpu, seen } = device({ stamps })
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
  assert.ok(Math.abs(imageShareMs(1000 / 60, 10, false, false)! - 1000 / 600) < 1e-12)
  assert.equal(imageShareMs(null, 10, false, false), undefined, 'the refresh not measured')
  assert.equal(imageShareMs(1000 / 60, 0, false, false), 0, 'a headroom of none: the least chunk')
  assert.equal(imageShareMs(1000 / 60, 10, true, false), Infinity, 'a session on the world clock')
  // The share, 2 ms, holds 12 832 voxels: 200 whole workgroups.
  assert.equal(pacedChunk(64000, 12832, 2, 1 << 20), 200 * WORKGROUP)
  assert.equal(pacedChunk(64000, 64000, 0, 1 << 20), 16 * WORKGROUP, 'never under sixteen')
  assert.equal(pacedChunk(64000, 2e5, 2, 5000), 5000, 'never past the most')
  assert.equal(pacedChunk(64000, 64, Infinity, 5000), 5000, 'the most, an unbounded share')
  // The share would hold 128 000 voxels after 6 400: the chunk doubles; a cost of none, under a clock's quantum, too.
  assert.equal(pacedChunk(6400, 128000, 2, 1 << 20), 200 * WORKGROUP, 'twice the last at most')
  assert.equal(pacedChunk(6400, Infinity, 2, 1 << 20), 200 * WORKGROUP, 'a cost of none')
  assert.equal(pacedChunk(6400, Infinity, 0, 1 << 20), 16 * WORKGROUP, 'none, and no share')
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
