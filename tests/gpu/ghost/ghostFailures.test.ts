// The failure words of a ghost proof (`ghostFailures.ts`), with no GPU: a reading that holds says
// nothing; a failing case is one line, the worst of what was seen in it — its worst instant, the
// images after the stop folded —; a report never passes its cap, the lines left out counted, the
// run's errors first; a run asked a regime by a name of none is refused; a twin play that parted
// says so, nothing the parting kept from it; a case that read nothing — no instant, no pixel left,
// no wake — fails by name; a line says which of its readings failed, its pixels past their bound
// or its blocks past the residue, how many and the most of each, that no block was half read where
// none was, and its tail.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bounded, failuresOf, MOST_LINES, skippedRegimes } from './ghostFailures.ts'
import type { GhostReading } from './ghostPage.ts'

type Played = GhostReading['cases'][number]

/** What both laws read of a case that holds. */
const HELD = {
  motion: 'object',
  speed: 'slow',
  cadence: 12,
  instants: [0.667],
  frames: 18,
  scale: 1,
  forget: 10,
  reach: 1,
  streak: 0,
  levels: 2,
  tolerance: { residue: 2, dither: 0, bits: [6, 6, 5], block: { levels: 2, side: 13 } },
  startHeld: true,
  holds: true,
  heldAfter: 12,
  wakePixels: 40,
  after: null,
  apart: null,
} as const
/** No block read past its levels, of those read. */
const BLOCKS = { read: 60, over: 0, most: 0.4 }
/** An instant at which no pixel left stood over, its edges a pixel wide. */
const NONE_OVER = {
  reach: 1,
  left: 100,
  skipped: 20,
  differ: 0,
  most: 0,
  over: 0,
  overBy: 0,
  blocks: BLOCKS,
  ages: null,
}

const twin = (more: Partial<Extract<Played, { law: 'twin' }>> = {}): Played => ({
  law: 'twin',
  ...HELD,
  parted: null,
  moving: [{ at: '0.667 s', ...NONE_OVER }],
  ...more,
})

/** The room it never covered, none of it apart. */
const ROOM_HELD = { read: 3000, over: 0, blocks: BLOCKS, box: null }

const presence = (more: Partial<Extract<Played, { law: 'presence' }>> = {}): Played => ({
  law: 'presence',
  ...HELD,
  tolerance: { ...HELD.tolerance, dither: 2 },
  smoothLevels: 6,
  restSmooth: 5000,
  unheld: [],
  wakeRead: 40,
  moving: [{ at: '0.417 s', ...NONE_OVER, smooth: 5000, room: ROOM_HELD }],
  ...more,
})

const reading = (...cases: Played[]) => ({
  errors: [],
  black: null,
  signature: { carried: 10 },
  cases,
})

test('a reading that holds says nothing', () => {
  assert.deepEqual(failuresOf(reading(twin(), presence()), []), [])
})

// Mutant: the worst instant taken as the one with fewer pixels over (`over(b) < over(a)`), red on
// the line.
test('a failing case is one line: its worst instants, the images after the stop folded', () => {
  const room = ROOM_HELD
  const failing = presence({
    heldAfter: 5,
    unheld: ['at 0.417 s'],
    moving: [
      {
        at: '0.417 s',
        reach: 1,
        left: 100,
        skipped: 20,
        differ: 3,
        most: 9,
        over: 3,
        overBy: 9,
        blocks: BLOCKS,
        ages: [4, 9],
        smooth: 5000,
        room,
      },
      {
        at: '0.750 s',
        reach: 1,
        left: 120,
        skipped: 20,
        differ: 7,
        most: 9,
        over: 7,
        overBy: 9,
        blocks: BLOCKS,
        ages: [2, 30],
        smooth: 5000,
        room: { read: 2800, over: 12, blocks: BLOCKS, box: [3, 4, 50, 60] },
      },
    ],
    after: {
      images: 4,
      first: 1,
      last: 9,
      ages: [1, 9],
      worst: { image: 2, left: 90, over: 11, blocks: 0 },
    },
  })
  const always = 'differ from a world that always stood there'
  const bound = "past 2 levels and the dither's 2 and a step of the history's store"
  assert.deepEqual(failuresOf(reading(failing), []), [
    [
      'object slow at 12/s: the view held 5 images after the stop, before its pass forgets in 10',
      'the world that always stood there never held at 0.417 s',
      `at 0.750 s, the smooth pixels left ${always}: 7 of the 120 ${bound} (by 9 at most), 2 to 30 images after it left: its light or shade stayed`,
      `at 0.750 s, the smooth pixels of the room it never covered ${always}: 12 of the 2800 ${bound}, in [3,4,50,60]: smoke, or light lagging far from the mover`,
      `after the stop, on 4 images (images 1 to 9 after it) the smooth pixels left ${always}, 1 to 9 images after it left; the worst, image 2: 11 of the 90 read ${bound}`,
    ].join('; '),
  ])
})

// Mutant: a report of exactly the cap cut (`lines.length < most`), red on the first.
test('a report never passes its cap, the lines left out counted', () => {
  const lines = (n: number) => Array.from({ length: n }, (_, k) => `line ${k}`)
  assert.deepEqual(bounded(lines(MOST_LINES), MOST_LINES), lines(MOST_LINES))
  const cases = Array.from({ length: 40 }, () => twin({ wakePixels: 0 }))
  const cut = failuresOf(reading(...cases), [])
  assert.equal(cut.length, MOST_LINES)
  assert.equal(cut.at(-1), `and ${40 - MOST_LINES + 1} more lines left out`)
  assert.equal(cut[0], 'object slow at 12/s: the motion swept no wake')
})

// Mutant: a name of no regime let through (`only !== undefined && !names.includes(only)` made
// `false`), red on the refusal.
test('a run asked a regime by a name of none is refused by name; one named plays alone', () => {
  const names = ['plain', 'page']
  assert.deepEqual(skippedRegimes(names, undefined), [false, false])
  assert.deepEqual(skippedRegimes(names, 'page'), [true, false])
  assert.throws(() => skippedRegimes(names, 'pgae'), /TRILLION3D_GHOST_REGIME=pgae names no regime/)
})

// Mutant: the run's own errors left out of its report (`appendAll(lines, read.errors)` dropped),
// red on the first line.
test('the errors the frames and the page threw lead the report, its cases after them', () => {
  const read = { ...reading(twin({ wakePixels: 0 })), errors: ['a frame threw'] }
  assert.deepEqual(failuresOf(read, ['the page threw']), [
    'a frame threw',
    'the page threw',
    'object slow at 12/s: the motion swept no wake',
  ])
})

// Mutant: a parted play read as one drawn to its end (`const parts = parted ?` made
// `const parts = false && parted ?`), red: the view never held, no wake, no parting.
test('a twin play that parted before the motion says so alone, nothing the parting kept from it', () => {
  const where = 'before the motion, the twin held 2 images after the moved world, both restarted'
  const parted = twin({ parted: where, holds: false, heldAfter: 0, wakePixels: 0, moving: [] })
  assert.deepEqual(failuresOf(reading(parted), []), [
    `object slow at 12/s: the moved world and its twin parted ${where}`,
  ])
})

// Mutant: a case read at no instant let through (`played.instants.length ?` made `true ?`), red.
test('a case its plan reads at no instant of its motion fails by name', () => {
  assert.deepEqual(failuresOf(reading(twin({ instants: [], moving: [] })), []), [
    'object slow at 12/s: read at no instant of its motion',
  ])
})

// Mutants: an instant that read none let through (`left === 0)` made `left < 0)`), red on the twin;
// a wake read nowhere let through (`wakePixels > 0 && wakeRead === 0` made `false`), red on the
// presence.
test('a case that read none of what the mover left fails by name, with the counts', () => {
  const unread = { ...NONE_OVER, at: '0.667 s', left: 0, skipped: 345 }
  const blindTwin = twin({ moving: [{ at: '0.333 s', ...NONE_OVER }, unread] })
  assert.deepEqual(failuresOf(reading(blindTwin), []), [
    'object slow at 12/s: at 0.667 s, none of the 345 pixels it left read, every one on its edges',
  ])
  const room = ROOM_HELD
  const rough = 'where the world that always stood there is not smooth'
  const blind = presence({ wakeRead: 0, moving: [{ ...unread, smooth: 0, room }] })
  assert.deepEqual(failuresOf(reading(blind), []), [
    [
      `object slow at 12/s: at 0.667 s, none of the 345 pixels it left read, every one on its edges or ${rough}`,
      `after the stop, none of the 40 pixels of its wake read, every one ${rough}`,
    ].join('; '),
  ])
})

/** What a twin's pixel is held to, in words. */
const TWIN_BOUND = "past 2 levels and a step of the history's store"

// Mutant: the tail's largest difference said as its count (`by ${left.most} levels` made
// `by ${left.differ} levels`), red on the line.
test('a twin case past its pixels’ bound says the levels, and beside them its tail', () => {
  const over = { ...NONE_OVER, left: 400, skipped: 0, differ: 120, most: 9, over: 12, overBy: 9 }
  const tail = { ...NONE_OVER, differ: 266, most: 2 }
  const failing = twin({
    moving: [
      { at: '0.333 s', ...tail },
      { at: '0.667 s', ...over, ages: [3, 60] },
    ],
  })
  assert.deepEqual(failuresOf(reading(failing), []), [
    `object slow at 12/s: at 0.667 s, the pixels left carry the mover: 12 of the 400 ${TWIN_BOUND} (by 9 at most), 3 to 60 images after it left (120 differ at all, by 9 levels at most)`,
  ])
})

// Mutants: the blocks left out of a line (`...blockWords(blocks, tolerance)` dropped in
// `pastWords`), red on both lines; a case failing by its blocks alone left unsaid (`overOf` made
// `read.over`), red on the first.
test('a case failing by its blocks says how many of those read, by their most mean, beside its pixels', () => {
  const veiled = { ...NONE_OVER, differ: 200, most: 2, blocks: { read: 380, over: 30, most: 2.4 } }
  const blocks =
    '30 of the 380 blocks of 13 × 13 round them past 2 levels by their mean (2.40 at most)'
  assert.deepEqual(
    failuresOf(reading(twin({ moving: [{ at: '0.667 s', ...veiled, ages: [3, 9] }] })), []),
    [
      `object slow at 12/s: at 0.667 s, the pixels left carry the mover: ${blocks}, 3 to 9 images after it left (200 differ at all, by 2 levels at most)`,
    ],
  )
  const both = { ...veiled, over: 5, overBy: 7, ages: [3, 9] as const }
  assert.deepEqual(failuresOf(reading(twin({ moving: [{ at: '0.667 s', ...both }] })), []), [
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
  assert.deepEqual(failuresOf(reading(twin({ moving: [unread] })), []), [
    `object slow at 12/s: ${line}, no block of 13 × 13 round them half read, ${tail}`,
  ])
  const exact = { residue: 0, dither: 0, bits: null, block: { levels: 1, side: 0 } }
  assert.deepEqual(failuresOf(reading(twin({ moving: [unread], tolerance: exact })), []), [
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
  assert.deepEqual(failuresOf(reading(twin({ after: { ...after, worst }, apart })), []), [
    [
      'object slow at 12/s: after the stop, on 2 images (images 3 to 4 after it) the pixels left carry the mover, 5 to 6 images after it left; the worst, image 3: 12 blocks round them past 2 levels by their mean',
      `80 images after the stop (forgotten in 10), apart from the twin ${TWIN_BOUND} {"room":0,"wake":2,"mover":0,"rim":0}, by the mean of blocks of 13 × 13 past 2 levels {"room":0,"wake":40,"mover":0,"rim":0} (3.10 at most) in [1,2,3,4]`,
    ].join('; '),
  ])
})
