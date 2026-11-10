import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import type { BenchReport } from '../report/merge.ts'
import { withTruth } from './judge.ts'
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
const report = (images: string[]) =>
  ({
    segments: [
      { name: 'still', images },
      { name: 'walk', images: [] },
    ],
  }) as unknown as BenchReport

test('each play’s capture is held to the truth: its FLIP, their median and spread', () => {
  const reference = image('truth.png')
  const judged = withTruth(
    report([image('a.png'), image('b.png', 40), image('c.png', 120)]),
    new Map([['still', truth(reference)]]),
  )
  const { flip, median, spread, commit, samples } = judged.segments[0].truth!
  assert.equal(flip[0], 0, 'a play equal to the truth is at 0')
  assert.ok(flip[1] > 0 && flip[2] > flip[1], 'the further a capture, the larger its FLIP')
  assert.equal(median, flip[1])
  assert.equal(spread, flip[2] - flip[0])
  assert.deepEqual([commit, samples], ['abcdef0123456789', 16])
  assert.equal(judged.segments[1].truth, null, 'a segment with no capture has no truth')
})

test('a capture of another size than the truth is refused by name', () => {
  assert.throws(
    () => withTruth(report([image('big.png', 0, 64)]), new Map([['still', truth(image('t.png'))]])),
    { message: /^BENCH_TRUTH_SIZE/ },
  )
})

test('the report says each camera’s FLIP, spread and the truth it was held to', () => {
  const judged = withTruth(
    report([image('a.png'), image('b.png', 40)]),
    new Map([['still', truth(image('t.png'))]]),
  )
  const text = truthSection(judged).join('\n')
  assert.match(text, /\| still /)
  assert.match(text, /abcdef0123/)
  assert.deepEqual(truthSection({ segments: [{ name: 'still', truth: null }] }), [])
})
