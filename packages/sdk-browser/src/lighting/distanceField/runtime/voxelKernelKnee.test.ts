// What a chunk's voxels cost the device past the part every chunk pays whatever its size (`deviceVoxels`, `readChunkTime`), on a device
// that runs no shader: its time grows little with the voxels till the device runs them all side by side, then more — the knee, 0.025 µs
// a voxel below it and 0.057 past it on the lead's ladder of the mirror chart (#1598). A slope read from the smallest chunk up to a size
// bounds the chunks up to that size; past the largest read, a voxel costs the least a voxel any chunk took at most. Where the slope
// from below the knee was carried past it, the chunk that crossed it took 1.35 ms past the 1.5 ms where the share at 120 Hz is 0.83.
// While one size was read the next is another, so a slope is read: where the share at 60 Hz holds about the first chunk, it was that
// size for good. A reading high by its scatter bounds less than another size's reading, which then sizes the chunk.
// Mutants, each red: `(shareMs - upTo) / least` as `(shareMs - upTo) / slope` (the slope from below the knee carried past it);
// `held >= sizes[0] && held < sizes[0] + WORKGROUP ? sizes[0] / 2 :` dropped (one size for good); `held = Math.max(held, ` as
// `held = Math.max(0, ` (the largest size alone: a high reading holds the chunks for good); the slope's floor at none; its ceiling at the
// least a voxel took;
// `if (sizes.length > KEPT_SIZES) {` as `if (false) {`; a size read again keeping its last reading; `first || sizing.largest ?` as
// `first ?` (each build sized from nothing again).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import { DISTANCE_FIELD_KERNEL_WORKGROUP as WORKGROUP } from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import { createImagePace, createVoxelKernel, imageShareMs } from './voxelKernel.ts'
import { deviceVoxels, noChunkTimes, readChunkTime } from './voxelChunks.ts'
import {
  buildOf,
  curveMs,
  curveOf,
  device,
  deviceOf,
  groups,
  job,
  settle,
} from './voxelKernel.fixture.ts'

/** `got` within a rounding of `want`. */
const near = (got: number, want: number, what: string) =>
  assert.ok(Math.abs(got - want) < 1e-9, `${what}: ${got}, not ${want}`)

test('the voxels a share holds: a slope from the smallest bounds up to its size, past it a voxel at the least any took, never below none nor above that least', () => {
  const times = noChunkTimes()
  readChunkTime(times, 4096, 1.6)
  near(deviceVoxels(times, 0.8), 2048, 'one size: the share at its whole time as its voxels’')
  near(deviceVoxels(times, 3.2), 8192, 'one size, twice its time')
  assert.equal(deviceVoxels(times, 1.6), 2048, 'never that size again: half of it')
  readChunkTime(times, 8192, 1.7)
  // The slope, 0.1 ms over 4096 voxels, holds 0.2 ms up to 8192; the 0.6 left at the least a voxel took, 1.7 ms over 8192.
  near(deviceVoxels(times, 0.8), 8192 + (0.6 * 8192) / 1.7, 'past the largest')
  near(deviceVoxels(times, 0.1), 4096, 'within the largest: what the slope holds')
  readChunkTime(times, 8192, 1.9)
  near(deviceVoxels(times, 0.8), 8192 + (0.6 * 8192) / 1.7, 'a size read again keeps its least')
  readChunkTime(times, 2048, 1.8)
  near(
    deviceVoxels(times, 0.8),
    8192 + (0.8 * 8192) / 1.7,
    'times falling with the voxels: a slope of none',
  )
  readChunkTime(times, 1024, 0.2)
  near(deviceVoxels(times, 0.8), 4096, 'no slope above the least a voxel took, 0.2 ms over 1024')
  const kept = noChunkTimes()
  for (let k = 1; k <= 9; k++) readChunkTime(kept, 1024 * k, k)
  assert.deepEqual(
    kept.sizes,
    [1, 3, 4, 5, 6, 7, 8, 9].map((k) => 1024 * k),
    'the smallest and seven',
  )
  assert.deepEqual(kept.ms, [1, 3, 4, 5, 6, 7, 8, 9])
})

/** The lead's ladder on the mirror chart: a chunk's voxels and the device's time for it, ms (#1598). */
const LADDER = [
  [512, 1.57],
  [16384, 1.97],
  [65536, 4.78],
  [130048, 10.35],
] as const

test('on the mirror chart’s curve, whose slope rises past a knee, no chunk takes more of the device than its share past what every chunk pays, and the chunks come to nine tenths of the most it holds', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  const past = (voxels: number) => curveMs(LADDER, voxels) - curveMs(LADDER, 0)
  for (const hz of [60, 120]) {
    const share = 100 / hz
    const stamps = curveOf(LADDER)
    const { chunks } = await buildOf(clock, WORKGROUP * 8192, { stamps, refreshMs: 1000 / hz })
    let most = 0
    while (past(most + WORKGROUP) <= share) most += WORKGROUP
    assert.ok(
      chunks.every((count) => past(count) <= share + 1e-6),
      `${hz} Hz, within ${share} ms: ${chunks}`,
    )
    const first = chunks.slice(0, 10)
    assert.ok(maxOf(first) >= 0.9 * most, `${hz} Hz, toward ${most}: ${first}`)
  }
})

test('a device that pays 1.5 ms a chunk has its chunks grow to what its share holds past it, whatever its read-back took, a reading high by its scatter holding them for no longer than another size’s reading', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  // 1.5 ms a chunk and 25 ns a voxel, its 7th reading 0.4 ms high: the share at 60 Hz, 1.67 ms, holds 66 666 voxels past the 1.5 ms,
  // 1041 workgroups.
  const stamps = () => deviceOf(25, 1_500_000, (k) => (k === 6 ? 400_000 : 0))
  const voxels = WORKGROUP * 16384
  const quick = await buildOf(clock, voxels, { readMs: 1, stamps: stamps() })
  const slow = await buildOf(clock, voxels, { readMs: 40, stamps: stamps() })
  assert.deepEqual(slow, quick, 'one sequence, the reads 1 ms or 40 ms')
  const { chunks } = quick
  assert.deepEqual(chunks.slice(0, 3), groups(64, 66, 130))
  assert.ok(chunks[7] > chunks[6], `past the size read high: ${chunks.slice(5, 9)}`)
  assert.ok(
    chunks.every((count) => count <= 1041 * WORKGROUP),
    'never past the share',
  )
  const late = chunks.slice(10, -1)
  assert.ok(
    late.every((count) => count >= 960 * WORKGROUP),
    `near the share: ${late}`,
  )
})

test('readings high by their scatter neither hold the chunks small for good nor let them run away', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  // 2.5 ms a chunk, past the share, and 25 ns a voxel; every other reading 0.4 ms high.
  const voxels = WORKGROUP * 8192
  const highEven = deviceOf(25, 2_500_000, (k) => (k % 2 ? 0 : 400_000))
  const highOdd = deviceOf(25, 2_500_000, (k) => (k % 2 ? 400_000 : 0))
  const even = await buildOf(clock, voxels, { stamps: highEven })
  const odd = await buildOf(clock, voxels, { stamps: highOdd })
  assert.deepEqual(even.chunks.slice(0, 2), groups(64, 35))
  assert.ok(
    even.chunks.every((count) => count * 25e-6 <= 1000 / 600),
    'never past the share',
  )
  const first = even.chunks.slice(0, 12)
  assert.ok(maxOf(first) >= 640 * WORKGROUP, `${first}`)
  // Read high at the smallest, the slope to the next size falls: none.
  assert.deepEqual(odd.chunks.slice(0, 3), groups(64, 40, 104), 'a slope falling with the voxels')
})

test('what a kernel’s chunks took is read from one build to the next: the next mesh starts where the last one’s chunks came to', async (t: TestContext) => {
  const clock = { now: 0 }
  t.mock.method(performance, 'now', () => clock.now)
  // 1.5 ms a chunk and 25 ns a voxel, at 60 Hz: a mesh of 65 536 voxels goes in six chunks, 64 workgroups, then 66 up to 404.
  const { gpu } = device({ stamps: deviceOf(25, 1_500_000) })
  const pace = createImagePace(() => imageShareMs(1000 / 60, 10, false, false))
  const kernel = createVoxelKernel(gpu, pace)
  const builds: number[][] = [[], []]
  for (const chunks of builds) {
    let ended = false
    const built = kernel(job(WORKGROUP * 1024), (_, results) => chunks.push(results.length / 2))
    void built.then(() => (ended = true))
    await settle()
    for (let image = 0; !ended && image < 256; image++) {
      pace.submitted()
      await settle()
    }
    await built
  }
  assert.deepEqual(builds[0].slice(0, 4), groups(64, 66, 130, 241))
  assert.ok(builds[1][0] > 404 * WORKGROUP, `the second mesh's first chunk: ${builds[1]}`)
})
