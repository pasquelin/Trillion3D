// The failure words of a ghost proof that tell which of a reading's two readings failed
// (`ghostFailures.ts`), with no GPU: a line says its blocks past the residue by their mean, how many
// of those read and the largest mean, beside its pixels past their bound; that no block was half
// read where a reading reads blocks and read none; the images after the stop and the farthest from
// the twin say their blocks; a failing report says first what its worlds drew at.
import test from 'node:test'
import assert from 'node:assert/strict'
import { qualityWords } from './ghostFailures.ts'
import { AT, linesOf, NONE_OVER, QUALITY, reading, twin } from './ghostFailures.fixture.ts'

/** What a twin's pixel is held to, in words. */
const TWIN_BOUND = "past 2 levels and a step of the history's store"

// Mutants: the blocks left out of a line (`...blockWords(blocks, tolerance)` dropped in
// `pastWords`), red on both lines; a case failing by its blocks alone left unsaid (`overOf` made
// `read.over`), red on the first.
test('a case failing by its blocks says how many of those read, by their most mean, beside its pixels', () => {
  const veiled = { ...NONE_OVER, differ: 200, most: 2, blocks: { read: 380, over: 30, most: 2.4 } }
  const blocks =
    '30 of the 380 blocks of 13 × 13 round them past 2 levels by their mean (2.40 at most)'
  assert.deepEqual(
    linesOf(reading(twin({ moving: [{ at: '0.667 s', ...veiled, ages: [3, 9] }] }))),
    [
      `object slow at 12/s: at 0.667 s, the pixels left carry the mover: ${blocks}, 3 to 9 images after it left (200 differ at all, by 2 levels at most)`,
    ],
  )
  const both = { ...veiled, over: 5, overBy: 7, ages: [3, 9] as const }
  assert.deepEqual(linesOf(reading(twin({ moving: [{ at: '0.667 s', ...both }] }))), [
    `object slow at 12/s: at 0.667 s, the pixels left carry the mover: 5 of the 100 ${TWIN_BOUND} (by 7 at most), ${blocks}, 3 to 9 images after it left (200 differ at all, by 2 levels at most)`,
  ])
})

// Mutant: a reading with no block half read left unsaid (`if (blocks.read === 0) return …` dropped
// in `blockWords`), red on the first.
test('a failing reading that read no block says so, where its blocks are read', () => {
  const thin = { ...NONE_OVER, over: 3, overBy: 6, differ: 3, most: 6, ages: [4, 4] as const }
  const unread = { at: '0.667 s', ...thin, blocks: { read: 0, over: 0, most: 0 } }
  const line = `at 0.667 s, the pixels left carry the mover: 3 of the 100 ${TWIN_BOUND} (by 6 at most)`
  const tail = '4 images after it left (3 differ at all, by 6 levels at most)'
  assert.deepEqual(linesOf(reading(twin({ moving: [unread] }))), [
    `object slow at 12/s: ${line}, no block of 13 × 13 round them half read, ${tail}`,
  ])
  const exact = { residue: 0, dither: 0, bits: null, block: { levels: 1, side: 0 } }
  assert.deepEqual(linesOf(reading(twin({ moving: [unread], tolerance: exact }))), [
    `object slow at 12/s: at 0.667 s, the pixels left carry the mover: 3 of the 100 past 0 levels (by 6 at most), ${tail}`,
  ])
})

// Mutants: the worst image's blocks left unsaid (`worst.blocks ?` made `false ?` in `afterPart`),
// red on the first part; the farthest image's blocks left unsaid (`.some((n) => n > 0)` made
// `.some(() => false)` in `apartWords`), red on the second.
test('the images after the stop and the farthest from the twin say their blocks past the residue', () => {
  const after = { images: 2, first: 3, last: 4, ages: [5, 6] as const }
  const worst = { image: 3, left: 50, over: 0, blocks: 12 }
  const none = { room: 0, wake: 0, mover: 0, rim: 0 }
  const blocks = { read: 5000, over: { ...none, wake: 40 }, most: 3.1 }
  const box: [number, number, number, number] = [1, 2, 3, 4]
  const apart = { image: 80, counts: { ...none, wake: 2 }, blocks, box }
  assert.deepEqual(linesOf(reading(twin({ after: { ...after, worst }, apart }))), [
    [
      'object slow at 12/s: after the stop, on 2 images (images 3 to 4 after it) the pixels left carry the mover, 5 to 6 images after it left; the worst, image 3: 12 blocks round them past 2 levels by their mean',
      `80 images after the stop (forgotten in 10), apart from the twin ${TWIN_BOUND} {"room":0,"wake":2,"mover":0,"rim":0}, by the mean of blocks of 13 × 13 past 2 levels {"room":0,"wake":40,"mover":0,"rim":0} (3.10 at most) in [1,2,3,4]`,
    ].join('; '),
  ])
})

// Mutant: a failing report's first line left out (`[qualityWords(read.quality), ...lines]` made
// `lines`), red on every failing report's first line.
test('what the worlds drew at says the preset, what gathered the indirect light and the smoothing', () => {
  assert.equal(qualityWords(QUALITY), AT)
  const field = {
    ...QUALITY,
    preset: 'balanced',
    gather: 'irradianceField',
    smoothing: 'medium',
  } as const
  assert.equal(
    qualityWords(field),
    'at the balanced preset: the indirect light by irradianceField, the screen probes high, the smoothing medium',
  )
  assert.match(
    qualityWords({ ...QUALITY, probes: 'off' }),
    /: no indirect light, the screen probes off/,
  )
})
