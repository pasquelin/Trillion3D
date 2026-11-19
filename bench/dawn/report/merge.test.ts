// The plays of a scenario merged into its report (`report.json`, which the mission's tools read):
// each play's frames left out of its times, by why, as its own segment counted them — the engine's
// sampled images among them, even where the play read other frames whole. A segment's booked sum is
// every play's passes' booked times added, and the passes its union left out are the middle play's,
// the play whose GPU time is the median.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BenchPlay } from '../runs/play.ts'
import { mergePlays } from './merge.ts'
import { spread, type NotWholeFrames } from './summary.ts'

/** A play of one segment, `still`, of three frames drawn and 10 ms, `notWhole` those of them it
 *  read not whole. */
const stillPlay = (notWhole: NotWholeFrames) =>
  ({
    calibration: { median: 1, gbPerSecond: 1 },
    errors: [],
    segments: [
      {
        name: 'still',
        measured: true,
        numbers: {
          gpuMs: spread([10]),
          drawn: 3,
          frames: 3,
          worstGpuMs: 10,
          worstCpuMs: 1,
          counterMax: {},
          notWhole,
        },
        doubts: [],
      },
    ],
  }) as unknown as BenchPlay

/** A play of one segment: its GPU time, the frame time and booked sum of its passes, the one pass
 *  its union left out; every other number absent. */
const movePlay = (gpuMs: number, bookedMs: number, left: string) =>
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
        resolved: { preset: left, drawn: {} },
        numbers: { gpuMs: { median: gpuMs }, counterMax: {}, hitchFrames: [], hitches: [] },
      },
    ],
    cpu: null,
    cpuSteps: null,
    engine: {},
    errors: [],
  }) as unknown as BenchPlay

test("the merged report keeps each play's frames not read whole, by why", () => {
  const counted: NotWholeFrames[] = [
    { capacity: 0, engine: 1, half: {} },
    { capacity: 0, engine: 0, half: { 'visibility secondary': 2 } },
  ]
  const [segment] = mergePlays(counted.map(stillPlay)).segments
  assert.deepEqual(segment.notWhole, counted, 'the engine-timed and the half-written, per play')
})

test('a segment’s booked sum spreads every play’s, its passes left out and what it ran at are the middle play’s', () => {
  const [move] = mergePlays([
    movePlay(12, 11.5, 'first'),
    movePlay(10, 9.5, 'second'),
    movePlay(11, 10.25, 'middle'),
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
  assert.equal(move.resolved.preset, 'middle', 'the quality and scale the middle play resolved')
})
