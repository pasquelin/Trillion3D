// The fog volume's history of a cell is read where the cell stood in the last view (`fogHistoryUV`), run as shipped: a cell behind
// the last eye stood nowhere in it — its division by a negative w mirrors it across the view, and its depth, below zero, has no
// slice: not a number, which no bound of the volume tells off (#1676). It falls off the last volume, which keeps none of its history; a cell in front of the eye reads its own place.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../materials/texture/shaderRun.fixture.ts'
import { FOG_PROGRAMS } from '../modules/fog/kit.fixture.ts'
import { camera, EYE, frameScope, image, previousOf } from './fogVolumeRun.fixture.ts'
import { CELL } from './fogScatterRun.fixture.ts'

/** Where the cell `CELL` reads its history, the last view's camera at `lastEye`, this one at `EYE`, both looking down −z. */
function historyOf(lastEye: [number, number, number]) {
  const frame = frameScope(image(camera(EYE), true, {}, { previous: previousOf(camera(lastEye)) }))
  const run = shaderRun<{
    fogHistoryUV: (P: number[]) => number[]
    fogCellPoint: (cell: number[], offset: number[]) => number[]
  }>(FOG_PROGRAMS.scatter, ['fogHistoryUV', 'fogCellPoint'], { frame })
  return run.fogHistoryUV(run.fogCellPoint(CELL, [0.5, 0.5, 0.5]).slice(0, 3))
}

test('a cell behind the last eye falls off the last volume; one in front of it reads its place', () => {
  // The last eye a kilometre further down −z: every cell lay behind it, so far that its depth has no slice at all.
  const behind = historyOf([EYE[0], EYE[1], EYE[2] - 1000])
  assert.ok(
    behind.some((x) => x < 0),
    `off the volume: ${behind}`,
  )
  const still = historyOf(EYE)
  assert.ok(
    still.every((x) => x >= 0 && x < 1),
    `its own place: ${still}`,
  )
})
