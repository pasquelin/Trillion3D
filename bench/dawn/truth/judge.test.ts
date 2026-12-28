import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import type { BenchReport } from '../report/merge.ts'
import { judgeShots, withTruth, type Capture } from './judge.ts'
import { truthSection } from './truthText.ts'
import type { TruthRecord } from './record.ts'

const dir = mkdtempSync(join(tmpdir(), 'judge-'))
/** A `side × side` image of a gradient, `shift` levels brighter. */
function image(name: string, shift = 0, side = 32) {
  const rgba = new Uint8Array(side * side * 4)
  for (let i = 0; i < side * side; i++) {
    const level = Math.min(255, ((i % side) * 7 + shift) | 0)
    rgba.set([level, level, level, 255], i * 4)
  }
  const path = join(dir, name)
  writeFileSync(path, encodePng(side, side, rgba))
  return path
}
const truth = (path: string): TruthRecord =>
  ({
    commit: 'abcdef0123456789',
    samples: 16,
    seconds: 40,
    framesToHold: 80,
    image: path,
  }) as TruthRecord
/** The captures of one play, each camera `shot` with the image at `path`. */
const play = (...captures: [string, string][]): Capture[] =>
  captures.map(([shot, path]) => ({ shot, path }))
const report = (segments: { name: string; captures: Capture[][] }[]) =>
  ({ segments }) as unknown as BenchReport

test('each play’s capture is held to its camera’s truth: its FLIP, their median and spread', () => {
  const judged = withTruth(
    report([
      {
        name: 'still',
        captures: [
          play(['still', image('a.png')]),
          play(['still', image('b.png', 40)]),
          play(['still', image('c.png', 120)]),
        ],
      },
      { name: 'walk', captures: [[], [], []] },
    ]),
    new Map([['still', truth(image('truth.png'))]]),
  )
  const [{ flip: means, median, spread, commit, samples, shot }] = judged.segments[0].truth
  const flip = means.filter((mean) => mean !== null)
  assert.equal(flip.length, 3, 'every play judged')
  assert.equal(shot, 'still')
  assert.equal(flip[0], 0, 'a play equal to the truth is at 0')
  assert.ok(flip[1] > 0 && flip[2] > flip[1], 'the further a capture, the larger its FLIP')
  assert.equal(median, flip[1])
  assert.equal(spread, flip[2] - flip[0])
  assert.deepEqual([commit, samples], ['abcdef0123456789', 16])
  assert.deepEqual(judged.segments[1].truth, [], 'a segment with no capture has no truth')
})

test('each shot of a path is held to its own truth, never the first play’s first shot to the last pose', () => {
  const truths = new Map([
    ['path-f00003', truth(image('t3.png'))],
    ['path-f00012', truth(image('t12.png', 90))],
  ])
  const shots = judgeShots(
    [
      play(['path-f00003', image('p3.png')], ['path-f00012', image('p12.png', 90)]),
      play(['path-f00012', image('q12.png', 90)], ['path-f00003', image('q3.png')]),
    ],
    truths,
  )
  assert.deepEqual(
    shots.map(({ shot, flip }) => [shot, flip]),
    [
      ['path-f00003', [0, 0]],
      ['path-f00012', [0, 0]],
    ],
    'each shot against its truth, whatever order the plays took them in',
  )
  assert.throws(() => judgeShots([play(['path-f00003', image('r3.png')]), play()], truths), {
    message: /^BENCH_TRUTH_UNJUDGED: play 2 took no capture of path-f00003/,
  })
})

test('every variant of a segment is held to the segment’s camera’s truth', () => {
  const judged = withTruth(
    report([
      { name: 'low:still', captures: [play(['still', image('low.png', 40)])] },
      { name: 'high:still', captures: [play(['still', image('high.png')])] },
    ]),
    new Map([['still', truth(image('t.png'))]]),
  )
  const flips = judged.segments.map((segment) => segment.truth[0]!.flip[0]!)
  assert.ok(flips[0]! > 0 && flips[1] === 0)
})

test('a capture of another size than the truth is refused by name', () => {
  assert.throws(
    () =>
      judgeShots(
        [play(['still', image('big.png', 0, 64)])],
        new Map([['still', truth(image('t.png'))]]),
      ),
    { message: /^BENCH_TRUTH_SIZE/ },
  )
})

test('the report says each camera’s FLIP, spread and the truth it was held to; one play’s spread is none', () => {
  const truths = new Map([['still', truth(image('t.png'))]])
  const plays = [play(['still', image('a.png')]), play(['still', image('b.png', 40)])]
  const text = truthSection([{ name: 'still', truth: judgeShots(plays, truths) }]).join('\n')
  assert.match(text, /\| still \| still /)
  assert.match(text, /abcdef0123/)
  const one = truthSection([{ name: 'still', truth: judgeShots(plays.slice(0, 1), truths) }])
  assert.equal(judgeShots(plays.slice(0, 1), truths)[0]!.spread, null)
  assert.match(one.join('\n'), /\| n\/a \|/)
  assert.doesNotMatch(one.join('\n'), /\| 0\.00000 \| abcdef/)
  assert.deepEqual(truthSection([{ name: 'still', truth: [] }]), [])
  assert.match(
    truthSection([{ name: 'still', truth: judgeShots(plays, truths) }], '## B')[0]!,
    /## B/,
  )
})

test('a still view is held to no truth: its frames are held to one another', () => {
  const captures = [[{ shot: 'start-f00000', path: 'x.png' }]]
  const still = { name: 'start', stand: true, captures }
  const judged = withTruth({ segments: [still] } as unknown as BenchReport, new Map())
  assert.deepEqual(judged.segments[0].truth, [])
})
