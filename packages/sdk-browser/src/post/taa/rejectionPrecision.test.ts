// The shading rejection in 16 bits and in 32 (`rejectionWgsl.ts`), each run at its own precision:
// every operation of the runner rounded to a half float or to a single (`toHalf`, `Math.fround`), on
// the same image and history, the entry's own text from the histories held to each other to the
// measure (`measureProgramOf`). The comparison is made in offsets from the filtered input, each
// rounded at its own size, so the two reject alike: a history its store rounds is never rejected in
// either, and a change is rejected by the same share to a half float's own rounding of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fromHalf, toHalf } from '../../../../math/src/float/half.ts'
import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
import { GUIDE_FORMATS as FORMATS, gridStepAt as stepAt } from './guide.fixture.ts'
import { LANE_ROWS_GUARANTEED, REJECT_SHADING_OVERSCAN } from './rejectionNetworkWgsl.ts'
import {
  type Column,
  columnOf,
  inLockstep,
  onUniformTile,
  type Texel,
  TILE,
} from './rejectionNetwork.fixture.ts'
import { measureProgramOf, movingField } from './rejectionField.fixture.ts'

type Measure = {
  heldMeasured: (
    input: Column,
    history: Column,
    cellError: number[],
    relax: number[],
    relaxing: boolean,
  ) => { blend: number[] }
}

const half = (x: number) => fromHalf(toHalf(x))
/** A precision the runner computes at: its rounding of a value, whether it is 16 bits. */
const PRECISIONS = [
  { name: '32 bits', round: Math.fround, sixteen: false },
  { name: '16 bits', round: half, sixteen: true },
] as const

/** `value` rounded by `round`: a number, each component of a vector; anything else as it is. */
const roundedBy = (round: (x: number) => number) => {
  const each = (value: unknown): unknown =>
    typeof value === 'number' ? round(value) : Array.isArray(value) ? value.map(each) : value
  return each
}

/** What the runner computes with at a precision: every operator's result and every root rounded by
 *  `round`; in 16 bits, the half float's conversions rounding what they make. Integers stay exact:
 *  the network's places are below 2048. What the measure reads beyond the lane's: no flicker
 *  measure, no analysis view. */
const scopeAt = (round: (x: number) => number, sixteen: boolean) => {
  const r = roundedBy(round)
  const b = builtins as unknown as Record<string, (...values: unknown[]) => unknown>
  return {
    view: { params: [0, 0, 0, 0], quality: [0, 0, 0, 0] },
    $b: (op: string, x: unknown, y: unknown) => r(b.$b(op, x, y)),
    sqrt: (x: unknown) => r(b.sqrt(x)),
    ...(sixteen
      ? {
          f16: (x: unknown) => r(b.f32(x)),
          vec2h: (...values: unknown[]) => r(b.vec2f(...values)),
          vec3h: (...values: unknown[]) => r(b.vec3f(...values)),
          vec4h: (...values: unknown[]) => r(b.vec4f(...values)),
        }
      : {}),
  }
}

const NONE = Array<number>(LANE_ROWS_GUARANTEED).fill(0)

/** The blend of each texel of the tile, its lanes run together at a precision, for the inputs and
 *  histories `inputs`, `histories` (the measurement space, rounded once to the precision as the
 *  program rounds its 32-bit measures). */
const tileAt = (
  format: (typeof FORMATS)[number],
  precision: (typeof PRECISIONS)[number],
  inputs: Texel[],
  histories: Texel[],
) => {
  const r = roundedBy(precision.round) as (t: Texel[]) => Texel[]
  const held = [r(inputs), r(histories)]
  const columns = inLockstep<Measure, number[]>(
    measureProgramOf(format, precision.sixteen),
    ['heldMeasured'],
    scopeAt(precision.round, precision.sixteen),
    (run, x, row) =>
      run.heldMeasured(columnOf(held[0], x, row), columnOf(held[1], x, row), NONE, NONE, false)
        .blend,
  )
  const blends = Array<number>(TILE * TILE)
  columns.forEach((column, lane) => {
    const x = lane % TILE,
      row = Math.floor(lane / TILE) * LANE_ROWS_GUARANTEED
    column.forEach((blend, k) => {
      blends[(row + k) * TILE + x] = blend
    })
  })
  return blends
}

/** Whether the texel `at` of the tile is one the workgroup writes. */
const written = (at: number) =>
  [at % TILE, Math.floor(at / TILE)].every(
    (v) => v >= REJECT_SHADING_OVERSCAN && v < TILE - REJECT_SHADING_OVERSCAN,
  )

test('a history its store rounds is never rejected, in 16 bits as in 32: a smooth ramp in deep shadow, mid grey and bright, its history the farther of the two grid points around it', () => {
  const levels = [0.05, 0.5, 0.9]
  for (const format of FORMATS) {
    const input = (x: number, y: number) =>
      levels.map((level, c) => level + (0.047 * x + 0.031 * y + 0.3 * c) * stepAt(format, level))
    const farther = (v: number) => {
      const step = stepAt(format, v)
      const below = Math.floor(v / step) * step
      return v - below >= below + step - v ? below : below + step
    }
    const tile = (value: (x: number, y: number) => number[]): Texel[] =>
      Array.from({ length: TILE * TILE }, (_, at) =>
        value(at % TILE, Math.floor(at / TILE)).map((g) => Math.fround(Math.fround(g) ** 2)),
      )
    const inputs = tile(input),
      histories = tile((x, y) => input(x, y).map(farther))
    for (const precision of PRECISIONS) {
      const blends = tileAt(format, precision, inputs, histories)
      blends.forEach((blend, at) => {
        if (written(at))
          assert.equal(blend, 1, `${format} in ${precision.name}: texel ${at} rejected to ${blend}`)
      })
    }
  }
})

test('a change of the shading is rejected alike in 16 bits and in 32, to a half float’s rounding of the factor', () => {
  // Values a half float holds, a uniform tile: every box is the value, every offset the change.
  for (const format of FORMATS)
    for (const [input, history] of [
      [0.5, 0.5 + 2 ** -6],
      [0.75, 0.75 - 2 ** -5],
      [0.0625, 0.0625 + 2 ** -9],
      [0.25, 0.25 + 2 ** -3],
    ]) {
      const [b32, b16] = PRECISIONS.map(({ round, sixteen }) => {
        const { heldMeasured } = onUniformTile<Measure>(
          measureProgramOf(format, sixteen),
          ['heldMeasured'],
          scopeAt(round, sixteen),
        )
        const column = (m: number) => Array.from({ length: LANE_ROWS_GUARANTEED }, () => [m, m, m])
        return heldMeasured(column(input), column(history), NONE, NONE, false).blend[0]
      })
      const where = `${format}: ${input} against ${history}`
      assert.ok(b32 < 1, `${where}: rejected in 32 bits (${b32})`)
      assert.ok(Math.abs(b16 - b32) <= 2 ** -8, `${where}: ${b16} in 16 bits, ${b32} in 32`)
    }
})

// What is left between the two: a texel whose change stands at the clamp's edge, where the box's
// bounds, a 16-bit blur of each neighbour, are rounded at the colour's size. Printed, for the
// pictures to judge: how far the blends stand at most, and how many texels one precision alone
// rejects.
test('on a moving field the two precisions’ rejections are measured against each other', (t) => {
  const field = Array.from({ length: TILE * TILE }, (_, at) =>
    movingField(at % TILE, Math.floor(at / TILE)),
  )
  const inputs = field.map((texel) => texel.input),
    histories = field.map((texel) => texel.history)
  const [b32, b16] = PRECISIONS.map((precision) =>
    tileAt('rgb10a2unorm', precision, inputs, histories),
  )
  let most = 0,
    apart = 0,
    count = 0
  b32.forEach((blend, at) => {
    if (!written(at)) return
    count++
    for (const b of [blend, b16[at]]) assert.ok(b >= 0 && b <= 1, `texel ${at}: ${b}`)
    most = Math.max(most, Math.abs(b16[at] - blend))
    if (b16[at] < 1 !== blend < 1) apart++
  })
  assert.ok(
    b32.some((blend, at) => written(at) && blend < 1),
    'the field moves: some rejection',
  )
  t.diagnostic(
    `${count} texels: the blends differ by ${most} at most, ${apart} rejected in one precision alone`,
  )
})
