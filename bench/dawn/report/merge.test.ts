// The plays of a scenario merged into its report (`report.json`, which the mission's tools read):
// each play's frames left out of its times, by why, as its own segment counted them — the engine's
// sampled images among them, even where the play read other frames whole.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { BenchPlay } from '../runs/play.ts'
import { mergePlays } from './merge.ts'
import { spread, type NotWholeFrames } from './summary.ts'

/** A play of one segment, `still`, of three frames drawn and 10 ms, `notWhole` those of them it
 *  read not whole. */
const play = (notWhole: NotWholeFrames) =>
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

test("the merged report keeps each play's frames not read whole, by why", () => {
  const counted: NotWholeFrames[] = [
    { engine: 1, half: {} },
    { engine: 0, half: { 'visibility secondary': 2 } },
  ]
  const [segment] = mergePlays(counted.map(play)).segments
  assert.deepEqual(segment.notWhole, counted, 'the engine-timed and the half-written, per play')
})
