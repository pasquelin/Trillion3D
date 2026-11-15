// The failure words of a ghost proof (`ghostFailures.ts`), with no GPU: a reading that holds says
// nothing; a failing case is one line, the worst of what was seen in it — its worst instant, the
// images after the stop folded —; a report never passes its cap, the lines left out counted, the
// run's errors first; a run asked a regime by a name of none is refused; a twin play that parted
// says so, nothing the parting kept from it; a case that read nothing — no instant, no pixel left,
// no wake — fails by name; a line says its pixels past their bound and its tail; a failing report
// says first what its worlds drew at; a run asked a preset it neither plays nor owes is refused.
// Its blocks' words are `ghostFailureBlocks.test.ts`'s.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bounded, failuresOf, MOST_LINES, skippedPresets, skippedRegimes } from './ghostFailures.ts'
import {
  AT,
  BLOCKS,
  linesOf,
  NONE_OVER,
  presence,
  reading,
  ROOM_HELD,
  twin,
} from './ghostFailures.fixture.ts'

test('a reading that holds says nothing', () => {
  assert.deepEqual(failuresOf(reading(twin(), presence()), []), [], 'not even its preset')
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
  assert.deepEqual(linesOf(reading(failing)), [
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
  assert.equal(cut.at(-1), `and ${40 - MOST_LINES + 2} more lines left out`)
  assert.deepEqual(cut.slice(0, 2), [AT, 'object slow at 12/s: the motion swept no wake'])
})

// Mutant: a name of no regime let through (`only !== undefined && !names.includes(only)` made
// `false`), red on the refusal.
test('a run asked a regime by a name of none is refused by name; one named plays alone', () => {
  const names = ['plain', 'page']
  assert.deepEqual(skippedRegimes(names, undefined), [false, false])
  assert.deepEqual(skippedRegimes(names, 'page'), [true, false])
  assert.throws(() => skippedRegimes(names, 'pgae'), /TRILLION3D_GHOST_REGIME=pgae names no regime/)
})

// Mutant: a preset of none let through (`!played.includes(only) && !owed.includes(only)` made
// `false`), red on the refusal.
test('a run asked a preset the proof neither plays nor owes is refused by name; one named plays alone', () => {
  const played = ['fine', 'max', 'cinematic']
  assert.deepEqual(skippedPresets(played, ['balanced'], undefined), [false, false, false])
  assert.deepEqual(skippedPresets(played, ['balanced'], 'max'), [true, false, true])
  assert.deepEqual(skippedPresets(played, ['balanced'], 'balanced'), [true, true, true], 'owed')
  assert.throws(
    () => skippedPresets(played, ['balanced'], 'smooth'),
    /TRILLION3D_GHOST_PRESET=smooth names no preset this ghost proof plays \(fine, max, cinematic\)/,
  )
})

// Mutant: the run's own errors left out of its report (`appendAll(lines, read.errors)` dropped),
// red on the first line.
test('the errors the frames and the page threw lead the report, its cases after them', () => {
  const read = { ...reading(twin({ wakePixels: 0 })), errors: ['a frame threw'] }
  assert.deepEqual(linesOf(read, ['the page threw']), [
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
  assert.deepEqual(linesOf(reading(parted)), [
    `object slow at 12/s: the moved world and its twin parted ${where}`,
  ])
})

// Mutant: a case read at no instant let through (`played.instants.length ?` made `true ?`), red.
test('a case its plan reads at no instant of its motion fails by name', () => {
  assert.deepEqual(linesOf(reading(twin({ instants: [], moving: [] }))), [
    'object slow at 12/s: read at no instant of its motion',
  ])
})

// Mutants: an instant that read none let through (`left === 0)` made `left < 0)`), red on the twin;
// a wake read nowhere let through (`wakePixels > 0 && wakeRead === 0` made `false`), red on the
// presence.
test('a case that read none of what the mover left fails by name, with the counts', () => {
  const unread = { ...NONE_OVER, at: '0.667 s', left: 0, skipped: 345 }
  const blindTwin = twin({ moving: [{ at: '0.333 s', ...NONE_OVER }, unread] })
  assert.deepEqual(linesOf(reading(blindTwin)), [
    'object slow at 12/s: at 0.667 s, none of the 345 pixels it left read, every one on its edges',
  ])
  const room = ROOM_HELD
  const rough = 'where the world that always stood there is not smooth'
  const blind = presence({ wakeRead: 0, moving: [{ ...unread, smooth: 0, room }] })
  assert.deepEqual(linesOf(reading(blind)), [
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
  assert.deepEqual(linesOf(reading(failing)), [
    `object slow at 12/s: at 0.667 s, the pixels left carry the mover: 12 of the 400 ${TWIN_BOUND} (by 9 at most), 3 to 60 images after it left (120 differ at all, by 9 levels at most)`,
  ])
})
