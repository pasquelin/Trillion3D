// The ghost judge's threads (#1598): a run's captures judged on one thread or on several give the
// same numbers and maps bit for bit, the same as in place, handed on in the captures' order whatever
// order the threads finish in; a capture that fails ends the whole by its name.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import type { CameraRecord } from '../capture/cameraRecord.ts'
import { writeDepth } from '../truth/depthView.ts'
import { judgeCapture, type CaptureJob, type CaptureResult } from './judgeJob.ts'
import { judgeInOrder, judgeThreads } from './judgePool.ts'
import { IDENTITY_MATRIX4 } from '../../../packages/math/src/matrix/matrix4.ts'

const camera: CameraRecord = {
  matrixWorld: Array.from(IDENTITY_MATRIX4),
  fov: 60,
  near: 0.1,
  zoom: 1,
  aspect: 1,
  jitter: [0, 0],
}

/**
 * Six captures of three plays: pictures of a fixed noise, each play's a little apart from the
 * reference's; the first capture four times as wide and high, so its thread ends last; the
 * second's reference keeping its depth with the first's, a window's mask between them; the last
 * a still view's, its pictures handed back.
 */
function captures(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'judge-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  let seed = 7
  const noise = () => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 16) & 255
  const png = (name: string, side: number, apart: number) => {
    const rgba = Uint8Array.from({ length: side * side * 4 }, () => noise())
    for (let i = 0; i < rgba.length; i += 4) rgba[i] = Math.min(255, rgba[i] + apart)
    const file = join(dir, `${name}.png`)
    writeFileSync(file, encodePng(side, side, rgba))
    return file
  }
  const depth = (name: string, near: number) =>
    writeDepth(
      join(dir, name),
      Float32Array.from({ length: 64 }, (_, i) => (i < 9 ? near : 5)),
    )
  return Array.from({ length: 6 }, (_, k): CaptureJob => {
    const side = k === 0 ? 32 : 8
    const shot = `walk-f0000${k}`
    const reference = { image: png(`${shot}-ref`, side, 0) }
    const depths =
      k === 1
        ? { now: { depth: depth('now', 2), camera }, before: { depth: depth('before', 5), camera } }
        : undefined
    return {
      shot,
      lives: [0, 1, 2].map((play) => png(`${shot}-play${play}`, side, 3 * play + k)),
      ...(k < 5 && { reference: { ...reference, ...(depths && { depths }) } }),
      ...(k === 5 && { pictures: true }),
    }
  })
}

/** The results of `jobs` judged on `threads` threads, and the order they were handed on in. */
async function judged(jobs: readonly CaptureJob[], threads: number) {
  const results: CaptureResult[] = [],
    order: number[] = []
  await judgeInOrder(jobs, threads, (result, at) => {
    results.push(result)
    order.push(at)
  })
  return { results, order }
}

test('one thread and three judge alike, bit for bit, as in place, handed on in order', async (t) => {
  const jobs = captures(t)
  const one = await judged(jobs, 1)
  const three = await judged(jobs, 3)
  assert.deepEqual(three.order, [0, 1, 2, 3, 4, 5], 'the captures’ order, the first ending last')
  assert.deepEqual(three.results, one.results)
  assert.deepEqual(one.results, jobs.map(judgeCapture), 'a thread’s numbers are the capture’s own')
  const [, windowed] = one.results
  assert.ok(windowed.mask?.some(Boolean), 'the second capture opens a window')
  assert.ok(
    one.results[0].judged.every(({ mean }) => mean > 0),
    'each play apart from the reference',
  )
  assert.equal(one.results[5].pictures?.length, 3, 'a still view’s pictures handed back')
})

test('a capture that fails ends the whole by its name', async (t) => {
  const [first, second] = captures(t)
  const wrong = { ...second, lives: [second.lives[0], first.lives[1]] }
  await assert.rejects(
    judgeInOrder([first, wrong], 2, () => {}),
    (error: Error) =>
      error.message.startsWith(
        `${wrong.shot}: BENCH_GHOST_SIZE: a live picture of 32×32 against a reference of 8×8`,
      ),
  )
})

test('a run judges on every core but one, as many as half the memory holds, one at least', () => {
  const GB = 1e9
  assert.equal(judgeThreads({}, 12, 24 * GB), 11)
  assert.equal(judgeThreads({}, 24, 24 * GB), 14, 'a larger machine is bound by its memory')
  assert.equal(judgeThreads({}, 1, 24 * GB), 1)
  assert.equal(judgeThreads({ BENCH_JUDGE_THREADS: '3' }, 12, 24 * GB), 3)
})
