// The plays of a run merged: a segment's booked sum is every play's passes' booked times added, and
// the passes its union left out are the middle play's, the play whose GPU time is the median.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BenchPlay } from '../runs/play.ts'
import { mergePlays } from './merge.ts'

/** A play of one segment: its GPU time, the frame time and booked sum of its passes, the one pass
 *  its union left out; every other number absent. */
const play = (gpuMs: number, bookedMs: number, left: string) =>
  ({
    bench: {},
    gpuBusy: { before: null, after: null },
    readySeconds: 1,
    calibration: { median: 1, gbPerSecond: 1 },
    machine: null,
    segments: [
      {
        name: 'move',
        measured: true,
        image: null,
        doubts: [],
        passTotals: { frameMs: gpuMs, bookedMs },
        dropped: [{ label: left, reason: 'no-work', frames: 1 }],
        numbers: { gpuMs: { median: gpuMs }, counterMax: {}, hitchFrames: [], hitches: [] },
      },
    ],
    cpu: null,
    cpuSteps: null,
    engine: {},
    errors: [],
  }) as unknown as BenchPlay

test('a segment’s booked sum spreads every play’s, its passes left out are the middle play’s', () => {
  const [move] = mergePlays([
    play(12, 11.5, 'first'),
    play(10, 9.5, 'second'),
    play(11, 10.25, 'middle'),
  ]).segments
  assert.deepEqual(
    [move.sumMs?.median, move.sumMs?.min, move.sumMs?.max],
    [10.25, 9.5, 11.5],
    'the booked times added, not the frame times',
  )
  assert.deepEqual(
    move.dropped.map(({ label }) => label),
    ['middle'],
  )
})
