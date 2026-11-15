// What the tests of a ghost proof's failure words share (`ghostFailures.test.ts`,
// `ghostFailureBlocks.test.ts`): readings of a case that holds by either law, the run's quality and
// its words, and a failing report's lines after them.
import assert from 'node:assert/strict'
import { failuresOf } from './ghostFailures.ts'
import type { GhostReading } from './ghostPage.ts'

export type Played = GhostReading['cases'][number]

/** What both laws read of a case that holds. */
export const HELD = {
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
export const BLOCKS = { read: 60, over: 0, most: 0.4 }
/** An instant at which no pixel left stood over, its edges a pixel wide. */
export const NONE_OVER = {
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

export const twin = (more: Partial<Extract<Played, { law: 'twin' }>> = {}): Played => ({
  law: 'twin',
  ...HELD,
  parted: null,
  moving: [{ at: '0.667 s', ...NONE_OVER }],
  ...more,
})

/** The room it never covered, none of it apart. */
export const ROOM_HELD = { read: 3000, over: 0, blocks: BLOCKS, box: null }

export const presence = (more: Partial<Extract<Played, { law: 'presence' }>> = {}): Played => ({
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

/** What the run's worlds drew at, and its words, which lead a failing report. */
export const QUALITY = {
  preset: 'fine',
  probes: 'high',
  gather: 'screenProbes',
  smoothing: 'high',
} as const
export const AT =
  'at the fine preset: the indirect light by screenProbes, the screen probes high, the smoothing high'

export const reading = (...cases: Played[]) => ({
  quality: QUALITY,
  errors: [],
  black: null,
  signature: { carried: 10 },
  cases,
})

/** The cases' lines of a failing report of `read`, its first line said to be what its worlds drew
 *  at. */
export function linesOf(read: Parameters<typeof failuresOf>[0], page: readonly string[] = []) {
  const [first, ...lines] = failuresOf(read, page)
  assert.equal(first, AT, 'a failing report says first what its worlds drew at')
  return lines
}
