// Builds in a row at the load's pace (`createVoxelLine`, `VoxelPace.loading`): the line of builds (`runtimeFields.ts` `measureLine`) asks
// the next job once every voxel of the last one is sent (`KernelLine.sent`), a few microtasks later. The line, waiting then on its oldest
// chunk's read-back, is woken by that job's arrival and sends it at once while fewer than four chunks fly: builds of one chunk each go
// four to a read-back's wait. Where nothing woke it, each build waited for the last one's results — one round trip of the device a
// build, behind the frame's own work: some 23 fields a second on a chart of 512 rocks, its first image withheld 54 s (#1606).
// Every voxel of generated builds is checked against what the fake device computes from its own scene and points (`fakeValue`).
// Mutants (`voxelLine.ts`), each red: the arrival's wake dropped (`else arriving.tell()` removed from `measure`: 48 waits for 48 builds,
// one in flight); `if (!pace.loading()) continue` dropped after the wait (once shown, a build arriving or a read-back coming — the
// chunks all sent or not — sends a chunk without an image); a
// chunk landing to the oldest job's `land` (the line never ends: the timeouts); a job's scene written only while no chunk flies (results
// over the last one's scene).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { DISTANCE_FIELD_KERNEL_WORKGROUP as WORKGROUP } from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import type { VoxelJob } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import { createImagePace, createVoxelKernel, imageShareMs } from './voxelKernel.ts'
import { device, fakeValue, settle } from './voxelKernel.fixture.ts'

/** A seeded generator of integers below `n`. */
function randomOf(seed: number) {
  let state = seed >>> 0 || 1
  return (n: number) => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) % n
  }
}

/** Job `k` of `count` voxels over a scene of `words` words, the first its own: each point's first float names its job and voxel. */
function jobOf(k: number, count: number, words: number): VoxelJob {
  const points = new Float32Array(4 * count)
  for (let v = 0; v < count; v++) points[4 * v] = k * 100_000 + v
  const scene = new Uint32Array(words)
  scene[0] = 1000 + k
  return { words: scene, count, points }
}

/** What job `job`'s results must be, every voxel (`fakeValue`). */
function expected(job: VoxelJob) {
  const values = new Uint32Array(2 * job.count)
  for (let v = 0; v < job.count; v++) values.set(fakeValue(job.words[0], job.points[4 * v]), 2 * v)
  return values
}

/** A line at the load's pace whose read-backs come when the test lets them all come (`round`), the page's clock standing; the jobs
 *  asked as the line of builds asks them: each once every voxel of the last is sent, `hops(k)` microtasks later. */
function lineOf(t: TestContext, loading = { loading: true }, signal?: AbortSignal) {
  t.mock.method(performance, 'now', () => 0)
  const due: (() => void)[] = []
  const { gpu, seen } = device({ map: () => new Promise<void>((come) => due.push(come)) })
  const pace = createImagePace(
    () => imageShareMs(1000 / 60, 10, false, loading.loading),
    () => loading.loading,
  )
  const kernel = createVoxelKernel(gpu, pace, signal)
  const lands: { job: number; first: number; values: Uint32Array }[] = []
  let flying = 0
  let most = 0
  const count = () => {
    flying = seen.submits - lands.length
    most = Math.max(most, flying)
  }
  const ask = async (jobs: VoxelJob[], hops: (k: number) => number) => {
    const built: Promise<void>[] = []
    for (const [k, job] of jobs.entries()) {
      built.push(
        kernel(job, (first, results) => {
          count()
          lands.push({ job: k, first, values: results.slice() })
        }),
      )
      count()
      await kernel.sent()
      for (let hop = hops(k); hop > 0; hop--) await Promise.resolve()
    }
    return Promise.allSettled(built)
  }
  const round = async () => {
    count()
    const come = due.splice(0)
    for (const one of come) one()
    await settle()
    return come.length > 0
  }
  return { ask, round, lands, seen, pace, kernel, most: () => most }
}

/** Every voxel of `jobs` landed in order — job after job, each in its order — to its own job, as `expected`; `upTo` jobs ended. */
function assertLanded(
  jobs: VoxelJob[],
  lands: ReturnType<typeof lineOf>['lands'],
  upTo = jobs.length,
) {
  let at = 0
  for (let k = 0; k < upTo; k++) {
    const got = new Uint32Array(2 * jobs[k].count)
    let next = 0
    for (; at < lands.length && lands[at].job === k; at++) {
      assert.equal(lands[at].first, next, `job ${k}: in order`)
      got.set(lands[at].values, 2 * next)
      next += lands[at].values.length / 2
    }
    assert.equal(next, jobs[k].count, `job ${k}: every voxel`)
    assert.deepEqual(got, expected(jobs[k]), `job ${k}: its own results, bit for bit`)
  }
  if (upTo === jobs.length) assert.equal(at, lands.length, 'nothing else landed')
}

test(
  'builds of one chunk asked one after another as each is sent go four to a read-back’s wait, never more than four flying',
  { timeout: 20_000 },
  async (t) => {
    const line = lineOf(t)
    const jobs = Array.from({ length: 48 }, (_, k) => jobOf(k, WORKGROUP * 4, 64))
    const asked = line.ask(jobs, () => 3)
    let ended = false
    void asked.then(() => (ended = true))
    await settle()
    let waits = 0
    for (let more = 0; !ended && more < 200; more++) if (await line.round()) waits++
    const settled = await asked
    assert.ok(settled.every(({ status }) => status === 'fulfilled'))
    assertLanded(jobs, line.lands)
    assert.ok(waits <= 48 / 4 + 1, `${waits} read-back waits for 48 builds`)
    assert.equal(line.most(), 4, 'four in flight')
  },
)

test(
  'generated builds — one chunk or several, scenes growing while chunks fly — land every voxel to their own build, in order, bit for bit',
  { timeout: 20_000 },
  async (t) => {
    for (let seed = 1; seed <= 24; seed++) {
      const random = randomOf(seed)
      let words = 16
      const jobs = Array.from({ length: 8 + random(40) }, (_, k) => {
        if (!random(6)) words += 4 + random(64)
        const count = random(3) ? 1 + random(WORKGROUP * 8) : WORKGROUP * (64 + random(512))
        return jobOf(k, count, words)
      })
      const line = lineOf(t)
      const asked = line.ask(jobs, () => random(8))
      let ended = false
      void asked.then(() => (ended = true))
      await settle()
      for (let more = 0; !ended && more < 4000; more++) await line.round()
      const settled = await asked
      assert.ok(
        settled.every(({ status }) => status === 'fulfilled'),
        `seed ${seed}`,
      )
      assertLanded(jobs, line.lands)
      assert.ok(line.most() <= 4, `seed ${seed}: ${line.most()} in flight`)
      t.mock.restoreAll()
    }
  },
)

test(
  'generated builds aborted while chunks fly: those ended landed whole and bit for bit, the others reject with the reason',
  { timeout: 20_000 },
  async (t) => {
    for (let seed = 1; seed <= 12; seed++) {
      const random = randomOf(seed * 7919)
      const jobs = Array.from({ length: 24 }, (_, k) =>
        jobOf(k, random(2) ? WORKGROUP * (1 + random(8)) : WORKGROUP * (64 + random(256)), 16 + k),
      )
      const abort = new AbortController()
      const line = lineOf(t, { loading: true }, abort.signal)
      const asked = line.ask(jobs, () => random(4))
      await settle()
      for (let rounds = 1 + random(10); rounds > 0; rounds--) await line.round()
      abort.abort(new Error('gone'))
      await settle()
      const settled = await asked
      const ended = settled.findIndex(({ status }) => status === 'rejected')
      const upTo = ended < 0 ? settled.length : ended
      for (const one of settled.slice(upTo))
        assert.equal(one.status === 'rejected' && (one.reason as Error).message, 'gone')
      assertLanded(
        jobs,
        line.lands.filter(({ job }) => job < upTo),
        upTo,
      )
      t.mock.restoreAll()
    }
  },
)

test(
  'once the first image is shown, a build arriving while the line waits on a read-back sends nothing without an image',
  { timeout: 20_000 },
  async (t) => {
    const session = { loading: true }
    const line = lineOf(t, session)
    const jobs = [jobOf(0, WORKGROUP * 4, 16), jobOf(1, WORKGROUP * 4, 16)]
    // The line waits on the first build's read-back; the first image is shown before the second build is asked.
    const asked = line.ask(jobs, (k) => {
      if (k === 0) session.loading = false
      return 0
    })
    await settle()
    assert.equal(
      line.seen.submits,
      1,
      'the first build’s chunk, the second none: no image submitted',
    )
    for (let more = 0; more < 8; more++) {
      line.pace.submitted()
      await line.round()
    }
    await asked
    assertLanded(jobs, line.lands)
  },
)

test(
  'once the first image is shown while the line waits on a read-back, the read-back that comes sends nothing without an image',
  { timeout: 20_000 },
  async (t) => {
    // Every voxel asked is sent: the line races the oldest's read-back with a job's arrival. The read-back wins, the first image
    // shown meanwhile; the next build is asked as the last one lands, as the line of builds may.
    const session = { loading: true }
    const line = lineOf(t, session)
    const jobs = [jobOf(0, WORKGROUP * 4, 16), jobOf(1, WORKGROUP * 4, 16)]
    const values = (job: number) => (first: number, results: Uint32Array) =>
      void line.lands.push({ job, first, values: results.slice() })
    let second: Promise<void> | undefined
    const first = line.kernel(jobs[0], (at, results) => {
      second ??= line.kernel(jobs[1], values(1))
      values(0)(at, results)
    })
    await settle()
    assert.equal(line.seen.submits, 1, 'the first build’s chunk')
    session.loading = false
    await line.round()
    assert.equal(line.seen.submits, 1, 'the second build’s chunk waits for an image')
    for (let more = 0; more < 8; more++) {
      line.pace.submitted()
      await line.round()
    }
    await first
    await second
    assertLanded(jobs, line.lands)
  },
)

test(
  'once the first image is shown while the line waits on a read-back with chunks left to send, the read-back sends none without an image',
  { timeout: 20_000 },
  async (t) => {
    // Four chunks fly and the build has more: the line waits on the oldest's read-back alone.
    const session = { loading: true }
    const line = lineOf(t, session)
    const jobs = [jobOf(0, WORKGROUP * 64 * 12, 16)]
    const asked = line.ask(jobs, () => 0)
    await settle()
    assert.equal(line.seen.submits, 4, 'four chunks in flight')
    session.loading = false
    await line.round()
    assert.equal(line.seen.submits, 4, 'the next chunk waits for an image')
    for (let more = 0; more < 64; more++) {
      line.pace.submitted()
      await line.round()
    }
    await asked
    assertLanded(jobs, line.lands)
  },
)
