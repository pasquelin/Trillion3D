// The full shading measure (the histories held to each other, then `measureRejection`, run by the
// lanes of a tile together) on a bar of the light a layer adds that moved two grid texels while the
// vector the history follows stood: the layer astray. The rejection reads that light sharp there
// (`layeredInput` at a share of one: the image composed) where it read it through the 3×3 blur the
// layers are read with elsewhere; both are measured, the store's error left out (`guideError` none),
// each blend derived below from the measure's constants.
//
// The tile is uniform down, so every 3×3 is its row's three texels: the blur ¼ ½ ¼ (the binomial's
// centre weight `FILTERING_WEIGHT`, F = ¼), the median the middle of three. In the measurement space,
// the background 0.04, the bar's light B = 0.6 over it, the input's bar over texels 8 to 15, the
// history's over 10 to 17; Q the display's step error (`DISPLAY_STEP_ERROR`).
//
// Read sharp, the hold keeps both as they are (each lies in the other's held box), so the history's
// offset from the input is −B at 8 and 9, +B at 16 and 17. At the trailing edge:
// - the filtered offset: B/4 at 15 and 18, 3B/4 at 16 and 17;
// - the filtered input: 0.49 at 15, 0.19 at 16, 0.04 past; its 3×3 box's top above it B/2 at 16, B/4
//   at 17, 0 at 18; the clamp's error the input's box size B times F/4 at 15 and 16, plus Q — Q twice
//   at 17 and 18, where the input's box is flat;
// - so the energy past the clamp: e15 = 0, e16 = 3B/4 − B/2 − (BF/4 + Q) = 3B/16 − Q,
//   e17 = 3B/4 − B/4 − 2Q = B/2 − 2Q, e18 = B/4 − 2Q, none past;
// - the deltas, the larger of the filtered offset and the box's size times F plus 2FQ:
//   d15 = BF + 2FQ = B/4 + Q/2, d16 = d17 = 3B/4, d18 = B/4, d19 = Q/2;
// - the medians: e16 at 16, e18 at 17 and 18 (e16 < e18 < e17), none at 15 and 19; their 3×3
//   maximum e16 at 15, e18 from 16 to 19, none at 20;
// - the blends: 1 − e16/d15 at 15, 1 − e18/d16 = 2/3 + 8Q/3B at 16 and 17, 1 − e18/d18 = 8Q/B at 18,
//   none at 19 (e18 against Q/2), whole at 14 and 20.
// The leading edge is the same eight texels before, the history then below the input.
//
// Read blurred, the bars' edges are B/4, 3B/4 a step and the hold keeps both as they are; at the
// trailing edge the energies are e15 = B/64 − Q, e16 = 13B/64 − Q, e17 = 23B/64 − Q, e18 = B/4 − 2Q,
// e19 = B/16 − 2Q, the deltas d14 = B/16 + Q/2, d15 = 5B/16, d16 = d17 = 5B/8, d18 = 5B/16,
// d19 = B/16, d20 = Q/2, the medians' maximum e15 at 14, e16 at 15, e18 from 16 to 19, e19 at 20: the
// blends 1 − e15/d14, 1 − e16/d15, 1 − e18/d16 twice, 1 − e18/d18, then none at 19 and 20.
//
// So read sharp the rejection holds to the texels the bar left and the one past them, its tail
// rejected all but 8Q/B; blurred it reaches a texel further and keeps a fifth of the tail. On the
// trail's own texels both keep two thirds: the median drops the energy's peak, one texel wide.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DISPLAY_STEP_ERROR } from './colorSpaceWgsl.ts'
import { FILTERING_WEIGHT } from './rejectionShared.ts'
import { LANE_ROWS_GUARANTEED, REJECT_SHADING_OVERSCAN } from './rejectionNetworkWgsl.ts'
import { measureProgramOf } from './rejectionField.fixture.ts'
import { type Column, columnOf, inLockstep, type Texel, TILE } from './rejectionNetwork.fixture.ts'

type Measure = {
  heldMeasured: (
    input: Column,
    history: Column,
    cellError: number[],
    relax: number[],
    relaxing: boolean,
  ) => { blend: number[] }
}

/** What the measure reads beyond the lane's: no flicker measure, no analysis view, no store error. */
const SCOPE = {
  view: { params: [0, 0, 0, 0], quality: [0, 0, 0, 0] },
  guideError: (m: number[]) => m.map(() => 0),
}
const NONE = Array<number>(LANE_ROWS_GUARANTEED).fill(0)
const BACKGROUND = 0.04,
  B = 0.6,
  Q = DISPLAY_STEP_ERROR,
  F = FILTERING_WEIGHT

/** The bar's light over texels `from` to `to` on the background, read sharp or through the blur. */
const barOf = (from: number, to: number, blurred: boolean) => (x: number) => {
  const light = (u: number) => (u >= from && u <= to ? B : 0)
  const added = blurred ? 0.25 * light(x - 1) + 0.5 * light(x) + 0.25 * light(x + 1) : light(x)
  return BACKGROUND + added
}

/** The blends of the inner texels of the tile by column, every row's alike or the column's list. */
function blendsOf(input: (x: number) => number, history: (x: number) => number) {
  const tile = (value: (x: number) => number): Texel[] =>
    Array.from({ length: TILE * TILE }, (_, at) => {
      const v = value(at % TILE)
      return [v, v, v]
    })
  const inputs = tile(input),
    histories = tile(history)
  const blends = inLockstep<Measure, number[]>(
    measureProgramOf('rgb10a2unorm'),
    ['heldMeasured'],
    SCOPE,
    (run, x, row) =>
      run.heldMeasured(columnOf(inputs, x, row), columnOf(histories, x, row), NONE, NONE, false)
        .blend,
  )
  const byColumn = new Map<number, number[]>()
  const inner = (i: number) => i >= REJECT_SHADING_OVERSCAN && i < TILE - REJECT_SHADING_OVERSCAN
  blends.forEach((column, lane) => {
    const x = lane % TILE,
      row = Math.floor(lane / TILE) * LANE_ROWS_GUARANTEED
    column.forEach((blend, r) => {
      if (inner(x) && inner(row + r)) byColumn.set(x, [...(byColumn.get(x) ?? []), blend])
    })
  })
  return (x: number) => {
    const all = byColumn.get(x)!
    for (const blend of all) assert.equal(blend, all[0], `column ${x}: every row alike`)
    return all[0]
  }
}

const near = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${what}: ${actual}, derived ${expected}`)
const saturate = (v: number) => Math.min(Math.max(v, 0), 1)
const printed = (blendAt: (x: number) => number, xs: number[]) =>
  xs.map((x) => `${x}:${blendAt(x).toFixed(4)}`).join(' ')

test("read sharp, a bar of a layer's light that moved apart from the vector followed is rejected over the texels it left and the one past them", () => {
  const blendAt = blendsOf(barOf(8, 15, false), barOf(10, 17, false))
  console.log(`sharp: ${printed(blendAt, [6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20])}`)
  const e16 = (3 * B) / 16 - Q,
    e18 = B / 4 - 2 * Q
  const trailing: Record<number, number> = {
    15: saturate(1 - e16 / (B * F + 2 * F * Q)),
    16: saturate(1 - e18 / ((3 * B) / 4)),
    17: saturate(1 - e18 / ((3 * B) / 4)),
    18: saturate(1 - e18 / (B / 4)),
    19: 0,
  }
  for (let x = REJECT_SHADING_OVERSCAN; x < TILE - REJECT_SHADING_OVERSCAN; x++) {
    const derived = trailing[x] ?? trailing[x + 8] ?? 1
    near(blendAt(x), derived, `column ${x}`)
  }
})

test("read blurred, the same bar's rejection reaches a texel further and keeps a fifth of its tail", () => {
  const blendAt = blendsOf(barOf(8, 15, true), barOf(10, 17, true))
  console.log(`blurred: ${printed(blendAt, [13, 14, 15, 16, 17, 18, 19, 20, 21])}`)
  const e15 = B / 64 - Q,
    e16 = (13 * B) / 64 - Q,
    e18 = B / 4 - 2 * Q
  const trailing: Record<number, number> = {
    13: 1,
    14: saturate(1 - e15 / (B / 16 + Q / 2)),
    15: saturate(1 - e16 / ((5 * B) / 16)),
    16: saturate(1 - e18 / ((5 * B) / 8)),
    17: saturate(1 - e18 / ((5 * B) / 8)),
    18: saturate(1 - e18 / ((5 * B) / 16)),
    19: 0,
    20: 0,
    21: 1,
  }
  for (const [x, derived] of Object.entries(trailing)) near(blendAt(+x), derived, `column ${x}`)
  for (const x of [24, 25, 26]) near(blendAt(x), 1, `column ${x}, far from the bar`)
})
