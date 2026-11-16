// The history of a probe no uniform probe of the last image stood on the plane of (#1598, `spAdaptiveHistory`, `probeFilterWgsl.ts`, run in
// JavaScript by `shaderRun`): a face narrower than a tile — a pillar's side seen nearly edge-on — has adaptive probes alone on it. Its
// history came from the last image's uniform probes round where it stood, all off its plane: it read none, and showed one image of rays at
// every image, at rest too. Now it reads the last image's adaptive probe nearest it on its plane, among those that image kept for the tile
// where it stood (that image's lists of the tiles), whole; one off its plane, or numbered past the atlas's rows, is not read; where a
// uniform probe stood on its plane, the uniform probes alone, as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  GATHER,
  LONGEST,
  MEMORY_PARAMS,
  runProbeFilter,
  wallProbe,
} from '../probeFilter.fixture.ts'

/** The code of the hits, the history's word of it, and the samples of a tile (the program's `[4, 2]`). */
const CODE = 40
const HIT = (CODE / 2) * 16
const SAMPLES = 8
/** The texel of the probe's octahedron the runs read. */
const T = [3, 5]

/** The last image's records: the uniform probe at the atlas's first place off the wall's plane where `uniformOff`, the adaptive probes
 *  at its second row on it, or off it at depth `adaptiveAt`. */
const recordOf =
  (uniformOff: boolean, adaptiveAt: (place: number[]) => number) => (at: number[]) =>
    at[1]! === 0 ? [0, 0, uniformOff ? 5 : 0.5, 1] : [at[0]! * 0.01, 0, adaptiveAt(at), 1]

/** One image of the filter for the wall probe at the atlas's first place, its uniform probe's history `uniform` and the adaptive
 *  probes' `adaptive` (the light of each), the last image's tile kept `kept` ranks numbered `numbers`: what it shows at `T` and keeps. */
function filtered(
  record: (at: number[]) => number[],
  kept: number,
  numbers: number[],
  adaptive = (place: number[]) => [0.6 + place[0]! * 0.1, 0.6, 0.6],
  maxAdaptive = 4,
) {
  const composite = {},
    historyInfo = {},
    historyRadiance = {},
    filteredOut = {},
    historyOut = {}
  const out: { shown?: number[]; kept?: number[] } = {}
  const lastIndices = new Array<number>(4 * SAMPLES).fill(0)
  numbers.forEach((number, rank) => (lastIndices[rank] = number))
  runProbeFilter(
    {
      sp: {
        ...MEMORY_PARAMS,
        size: [16, 8, 8, 0],
        grid: [2, 1, 3, maxAdaptive],
        counts: [LONGEST, 2, 0, 0],
      },
      probePixels: [0],
      composite,
      historyInfo,
      historyRadiance,
      filtered: filteredOut,
      historyOut,
      lastHeader: [kept, 0],
      lastIndices,
      spProbeOrDead: () => wallProbe(1),
      spHistoryTile: () => [0, 0, 1],
      spTargetDither: () => 0.5,
      textureLoad: (texture: object, at: number[]) => {
        if (texture === composite) return [0.2, 0.2, 0.2, CODE]
        if (texture === historyInfo) return record(at)
        const place = [Math.floor(at[0]! / GATHER), Math.floor(at[1]! / GATHER)]
        return place[1] === 0 ? [0.9, 0.9, 0.9, HIT + 6] : [...adaptive(place), HIT + 6]
      },
      textureStore: (texture: object, _at: number[], value: number[]) => {
        if (texture === filteredOut) out.shown = value
        else out.kept = value
      },
    },
    [T],
  )
  return out
}

/** The light a history of six images of `light` and this image's 0.2 give. */
const blended = (light: number) => light + (0.2 - light) / 7

test('a probe no uniform probe stood on the plane of reads the last image’s adaptive probe of its tile on its plane: its history climbs', () => {
  // Rank 2 of the tile was the adaptive probe numbered 0: index 2, the atlas's place (0, 1), on the wall's plane.
  const read = filtered(
    recordOf(true, () => 0.5),
    0b100,
    [0, 0, 0],
  )
  assert.ok(Math.abs(read.shown![0]! - blended(0.6)) < 1e-12, `${read.shown}`)
  assert.equal(read.kept![3]! & 15, 7, 'six images and this one')
})

test('of the adaptive probes on its plane, the nearest; one off its plane, or numbered past the atlas’s rows, is none', () => {
  // Ranks 0 and 1: numbers 1 and 0, the places (1, 1) and (0, 1); the second nearer (its point at x 0, the probe's at 0).
  const both = filtered(
    recordOf(true, () => 0.5),
    0b11,
    [1, 0],
  )
  assert.ok(Math.abs(both.shown![0]! - blended(0.6)) < 1e-12, `${both.shown}`)
  const off = filtered(
    recordOf(true, () => 3),
    0b1,
    [0],
  )
  assert.deepEqual(off.shown, [0.2, 0.2, 0.2, CODE], 'off its plane: its own rays alone, as before')
  const past = filtered(
    recordOf(true, () => 0.5),
    0b1,
    [0],
    undefined,
    0,
  )
  assert.deepEqual(past.shown, [0.2, 0.2, 0.2, CODE], 'past the atlas: none')
})

test('where a uniform probe stood on its plane, the uniform probes alone, as before', () => {
  const read = filtered(
    recordOf(false, () => 0.5),
    0b100,
    [0, 0, 0],
  )
  assert.ok(Math.abs(read.shown![0]! - blended(0.9)) < 1e-12, `${read.shown}`)
})
