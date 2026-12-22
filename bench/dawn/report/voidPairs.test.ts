// An image taken before the scene was whole may miss an object (#1710): every comparison with it is
// void, said so by name and left out of every number, never failed.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodePng } from '../../../packages/sdk-node/src/image/png.mts'
import type { BenchPlay } from '../runs/play.ts'
import { judgeShots } from '../truth/judge.ts'
import type { TruthRecord } from '../truth/record.ts'
import { abPlayText } from './abLapsText.ts'
import { abPairs, pairRows, refuseAbCensus, refuseAbPhases, sideCensus } from './abPairs.ts'
import { mergePlays } from './merge.ts'
import { sameImages } from './reportText.ts'
import { voidOf, voidSection, wholeSegments } from './voidPairs.ts'

const incomplete = 'programs compiling 1 (resolve water)'
const VOID = 'void: programs compiling 1 (resolve water)'

/** The files of 2x2 images, each of one grey level. */
function images(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'void-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return (name: string, level: number) => {
    const path = join(dir, `${name}.png`)
    writeFileSync(path, encodePng(2, 2, new Uint8Array(16).fill(level)))
    return path
  }
}

test('a comparison is void by any side, each reason said once; whole sides give none', () => {
  assert.equal(voidOf({ incomplete }, { incomplete }), VOID)
  assert.equal(
    voidOf({ incomplete }, { incomplete: 'a program landed' }),
    `${VOID}; a program landed`,
  )
  assert.equal(voidOf({}, null, undefined, { incomplete: undefined }), null)
})

test('an A/B pair with a void side says why in place of its numbers, and its phases end no run', () => {
  const grey = { width: 1, height: 1, rgba: new Uint8Array(4) }
  const pairs = abPairs(
    [{ shot: 's', path: 'a', phase: 'pages=3' }],
    [{ shot: 's', path: 'b', phase: 'pages=4', incomplete }],
    () => grey,
  )
  assert.deepEqual(pairRows(pairs), [['s', VOID, '—', '—', 'pages=3', 'pages=4']])
  assert.doesNotThrow(() => refuseAbPhases(pairs))
})

test('two plays of one image are not compared where one may miss an object', (t) => {
  const image = images(t)
  const play = (path: string, extra = {}) =>
    ({
      calibration: { median: 1, gbPerSecond: 1 },
      errors: [],
      segments: [
        {
          name: 'still',
          image: { path },
          captures: [{ shot: 'still', path, ...extra }],
          numbers: { gpuMs: { median: 1 }, counterMax: {}, hitchFrames: [], hitches: [] },
        },
      ],
    }) as unknown as BenchPlay
  const [segment] = mergePlays([
    play(image('a', 9)),
    play(image('b', 9)),
    play(image('c', 200), { incomplete }),
  ]).segments
  assert.deepEqual(segment.sameImages[1], { void: VOID })
  assert.equal(sameImages(segment), '0 px, void')
  assert.deepEqual(
    voidSection([segment]).filter((line) => line.startsWith('- ')),
    [`- still, play 3, still: ${VOID}`],
  )
  assert.deepEqual(voidSection([{ name: 'still', captures: [[{ shot: 'still' }]] }]), [])
})

test('a void capture has no error against its truth, and moves neither the median nor the spread', (t) => {
  const image = images(t)
  const truth = { image: image('t', 9), commit: 'c', samples: 1 } as TruthRecord
  const plays = [
    [{ shot: 'still', path: image('a', 9) }],
    [{ shot: 'still', path: image('b', 200), incomplete }],
  ]
  const [judged] = judgeShots(plays, new Map([['still', truth]]))
  assert.deepEqual([judged.flip, judged.median, judged.spread], [[0, null], 0, null])
  const [against] = judgeShots(plays, new Map([['still', { ...truth, incomplete }]]))
  assert.deepEqual([against.flip, against.median], [[null, null], null], 'a void truth judges none')
})

test('a ghost path leaves a void capture out of every play, by the plays or by the reference it is held to', () => {
  const play = (extra = {}) => [{ shot: 'walk-f0' }, { shot: 'walk-f1', ...extra }]
  const walk = { name: 'walk', captures: [play(), play({ incomplete })] }
  const left = { name: 'walk', captures: [[{ shot: 'walk-f0' }], [{ shot: 'walk-f0' }]] }
  assert.deepEqual(wholeSegments([walk], null), { segments: [left], voids: [`walk-f1: ${VOID}`] })
  const sound = { name: 'walk', captures: [play(), play()] }
  const references = new Map([['walk-f1', { incomplete }]])
  assert.deepEqual(wholeSegments([sound], references).segments, [left])
  assert.deepEqual(wholeSegments([{ ...sound, stand: true }], references).voids, [])
  assert.deepEqual(wholeSegments([sound], null), { segments: [sound], voids: [] })
})

test('two sides whose census moved as one missed an object are said void, and refused as no two scenes', () => {
  const drew = (clusters: number, extra = {}) => ({
    segments: [{ name: 'walk', census: { objects: 40, clusters }, ...extra }],
  })
  const drawn = sideCensus(drew(9000), drew(4000, { incomplete }))
  assert.equal(
    drawn.lines[2],
    `- walk: A objects 40, clusters 9000; B objects 40, clusters 4000 (${VOID})`,
  )
  assert.doesNotThrow(() => refuseAbCensus(drawn.moved))
  const whole = sideCensus(drew(9000), drew(4000))
  assert.throws(() => refuseAbCensus(whole.moved), /^Error: BENCH_AB_CENSUS/)
})

test('a pose that may miss an object says so in the A/B of one play, its numbers unsaid', () => {
  const header = {
    ...{ page: 'p', scenario: 's', commit: 'c0ffee0000', setting: 'x', values: [0, 1] as [0, 1] },
    ...{ rounds: 1, readySeconds: 1, calibrationMs: 1, seconds: 1 },
  }
  const pose = { pose: 'end', pixels: 4, differing: 3, largestStep: 9 }
  const text = abPlayText(header, [], [{ ...pose, held: [true, false], void: VOID }])
  assert.ok(text.includes(`| end | ${VOID} | 4 | — | yes | no |`), text)
})
