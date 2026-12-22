// A ghost run's block: each play's frames held to the reference of the same instant, a window
// opened where the references' depths tell what a frame uncovered, a still view held to itself,
// every number by name with its median and spread over the plays, the worst frames kept, the A/A
// floor, the path's thresholds set then held; plays of another world refused by name.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import type { CameraRecord } from '../capture/cameraRecord.ts'
import { writeDepth } from '../truth/depthView.ts'
import type { TruthRecord } from '../truth/record.ts'
import { ghostBlock, ghostFails, refuseNothingJudged, type GhostRun } from './ghostRun.ts'
import { IDENTITY_MATRIX4 } from '../../../packages/math/src/matrix/matrix4.ts'

/** The block of a run, its captures judged on two threads, said to no one. */
const judge = (...[report, run, references]: Parameters<typeof ghostBlock>) =>
  ghostBlock(report, run, references, { threads: 2, say: () => {} })

const [W, H] = [4, 2]
const grey = () => new Uint8Array(W * H * 4).fill(128)
const camera: CameraRecord = {
  matrixWorld: Array.from(IDENTITY_MATRIX4),
  fov: 60,
  near: 0.1,
  zoom: 1,
  aspect: W / H,
  jitter: [0, 0],
}

/**
 * A path of three frames held to its references: frame 1 uncovers its first pixel (a mover came
 * from 5 m to 2 m), the references keeping the depth of frames 0 and 1. Play 1 draws them all as
 * the reference does; play 2 draws that pixel white at frame 2 (it remembers). A still view of three
 * frames that hold.
 */
function run(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'ghost-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const png = (name: string, rgba: Uint8Array) => {
    const file = join(dir, `${name}.png`)
    writeFileSync(file, encodePng(W, H, rgba))
    return file
  }
  const depths = [Array(W * H).fill(5), [2, ...Array(W * H - 1).fill(5)]]
  const references = new Map(
    [0, 1, 2].map((frame) => {
      const shot = `walk-f0000${frame}`
      const depth = depths[frame] && writeDepth(join(dir, shot), Float32Array.from(depths[frame]))
      const record = { shot, image: png(shot, grey()), commit: 'c0ffee0000a', samples: 64 }
      return [shot, { ...record, quality: 'fine', camera, ...(depth && { depth }) }]
    }),
  ) as unknown as Map<string, TruthRecord>
  const white = grey().fill(255, 0, 4)
  const play = (k: number, last = grey()) =>
    [grey(), grey(), last].map((rgba, frame) => ({
      shot: `walk-f0000${frame}`,
      frame,
      path: png(`play${k}-${frame}`, rgba),
    }))
  const still = [0, 1, 2].map((frame) => ({
    shot: `end-f0000${frame}`,
    frame,
    path: png(`end${frame}`, grey()),
  }))
  const segments = [
    { name: 'walk', captures: [play(1), play(2, white)] },
    { name: 'end', stand: true, captures: [still, still] },
  ]
  const ghost: GhostRun = {
    mode: 'judged',
    page: 'long-district',
    path: 'walk',
    folder: join(dir, 'kept'),
    thresholds: join(dir, 'thresholds', 'long-district-walk.thresholds.json'),
    tighten: false,
  }
  return { dir, references, segments, ghost }
}

test('each play’s frames are held to the reference of the same instant, a window opened where one uncovered', async (t) => {
  const { references, segments, ghost } = run(t)
  const block = await judge({ segments }, ghost, references)
  const [path] = block.paths
  const [first, second] = path.plays
  assert.deepEqual(
    first.frames.map(({ error }) => error.mean),
    [0, 0, 0],
  )
  assert.ok(second.frames[2].error.mean > 0, 'play 2 remembers at frame 2')
  assert.deepEqual(
    first.frames.map(({ error }) => error.inMask),
    [null, 0, null],
    'a mask at the window’s first frame alone',
  )
  const [window] = second.windows.windows
  assert.deepEqual([window.frame, window.pixels], [1, 1])
  assert.equal(window.errors[0], 0)
  assert.ok(window.errors[1]! > 0, 'the uncovered pixel, still wrong a frame later')
  assert.deepEqual(window.errors.slice(2), [null, null, null, null, null, null])
  assert.equal(block.reference?.samples, 64)
})

test('every number by name, each play’s, their median and spread; the still view held to itself', async (t) => {
  const { references, segments, ghost } = run(t)
  const { numbers, stills } = await judge({ segments }, ghost, references)
  const worst = numbers['walk.frame.mean.worst']
  assert.equal(worst.plays[0], 0)
  assert.ok(worst.plays[1]! > 0)
  assert.equal(worst.spread, worst.plays[1])
  assert.ok('walk.window.mean.1' in numbers)
  assert.deepEqual(numbers['end.still.over3'].plays, [0, 0])
  assert.equal(stills[0].plays[0].frames, 3)
})

test('the first play’s worst frames are kept as pictures, the mask beside the window’s', async (t) => {
  const { references, segments, ghost } = run(t)
  const { paths } = await judge({ segments }, ghost, references)
  assert.equal(paths[0].kept.length, 3 * 3 + 1)
  assert.ok(readdirSync(ghost.folder).some((file) => /^walk-\d-frame1-mask\.png$/.test(file)))
})

test('the A/A floor counts the pixels each play differs from the first by, and sizes it', async (t) => {
  const { references, segments, ghost } = run(t)
  const { aa, floor } = await judge({ segments }, { ...ghost, mode: 'aa' }, references)
  const walk = aa.filter(({ shot }) => shot.startsWith('walk'))
  assert.deepEqual(
    walk.map(({ differing }) => differing),
    [[0], [0], [1]],
  )
  const [, , white] = walk
  for (const { mean, p95 } of walk.slice(0, 2))
    assert.deepEqual([mean, p95], [[0], [0]], 'a capture equal to the first play’s: no error')
  assert.ok(white.mean[0] > 0, 'the white pixel, its image error')
  assert.ok(white.p95[0] >= white.mean[0])
  // Over the six captures held (the path's three, the still view's three): one differs.
  assert.deepEqual([floor?.captures, floor?.differing, floor?.pixels], [6, 1, 1])
  assert.deepEqual(
    [floor?.mean.worst, floor?.mean.shot, floor?.mean.play],
    [white.mean[0], 'walk-f00002', 2],
  )
  assert.equal(floor?.mean.mean, white.mean[0] / 6, 'the mean over every capture held')
  assert.equal(floor?.p95.worst, white.p95[0])
  const alone = { segments: [{ ...segments[0], captures: [segments[0].captures[0]] }] }
  assert.equal((await judge(alone, { ...ghost, mode: 'aa' }, references)).floor, null)
})

test('the path’s thresholds are set by its first run, then held: a worse run fails by name', async (t) => {
  const { references, segments, ghost } = run(t)
  const set = await judge({ segments: [segments[0]] }, ghost, references)
  assert.deepEqual([set.thresholds?.set, existsSync(ghost.thresholds)], [true, true])
  assert.equal(ghostFails(set), false)
  const worse = [{ ...segments[0], captures: [segments[0].captures[1], segments[0].captures[1]] }]
  const held = await judge({ segments: worse }, ghost, references)
  assert.equal(held.thresholds?.set, false)
  const failures = held.thresholds!.failures
  assert.ok(
    failures.some((failure) => /^walk\.frame\.mean\.mean = /.test(failure)),
    `${failures}`,
  )
  assert.equal(ghostFails(held), true)
})

test('plays of another world than the references’ are refused by name', async (t) => {
  const { references, segments, ghost } = run(t)
  const moved = segments[0].captures.map((play) =>
    play.map((capture) => ({ ...capture, poses: '3:aa' })),
  )
  for (const record of references.values()) record.poses = '3:bb'
  const elsewhere = { segments: [{ name: 'walk', captures: moved }] }
  await assert.rejects(judge(elsewhere, ghost, references), { message: /^BENCH_GHOST_POSES/ })
})

test('a capture that may miss an object is left out, said, and sets nor holds no threshold (#1710)', async (t) => {
  const { references, segments, ghost } = run(t)
  const [sound, worse] = segments[0].captures
  const late = worse.map((c) =>
    c.frame === 2 ? { ...c, incomplete: 'programs compiling 1 (resolve water)' } : c,
  )
  const walk = { name: 'walk', captures: [sound, late] }
  const block = await judge({ segments: [walk] }, ghost, references)
  assert.deepEqual(block.voids, ['walk-f00002: void: programs compiling 1 (resolve water)'])
  assert.deepEqual(
    block.paths[0].plays.map(({ frames }) => frames.map(({ error }) => error.mean)),
    [
      [0, 0],
      [0, 0],
    ],
    'the image that misses an object weighs nowhere',
  )
  assert.deepEqual([block.thresholds, existsSync(ghost.thresholds)], [null, false])
  assert.equal(ghostFails(block), false)
  assert.doesNotThrow(() => refuseNothingJudged(block, false), 'two captures were judged')
  // Every capture void: nothing judged is no success, but for a run that asks that state.
  const none = { name: 'walk', captures: [late.slice(2), late.slice(2)] }
  const nothing = await judge({ segments: [none] }, ghost, references)
  assert.deepEqual(nothing.paths, [])
  assert.throws(
    () => refuseNothingJudged(nothing, false),
    /^Error: BENCH_GHOST_VOID: .*\(1\):\nwalk/,
  )
  assert.doesNotThrow(() => refuseNothingJudged(nothing, true))
  assert.doesNotThrow(() => refuseNothingJudged(null, false))
})

test('two plays held to each other judge something though one capture is void (#1710)', async (t) => {
  const { segments, ghost } = run(t)
  const [sound, other] = segments[0].captures
  const holed = other.map((c) => (c.frame === 2 ? { ...c, incomplete: 'an object joining' } : c))
  const block = await judge(
    { segments: [{ name: 'walk', captures: [sound, holed] }] },
    { ...ghost, mode: 'aa' },
    null,
  )
  assert.deepEqual([block.aa.length, block.paths.length, block.voids?.length], [2, 0, 1])
  assert.doesNotThrow(() => refuseNothingJudged(block, false))
})
