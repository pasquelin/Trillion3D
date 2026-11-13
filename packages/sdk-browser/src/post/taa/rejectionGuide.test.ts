// The shading rejection against the history it keeps (`guideWgsl.ts`), the entry's own text from the
// histories held to each other to the measure (`measureRejection`), run by the lanes of a tile
// together (`inLockstep`): a history its store rounds is never rejected, at any level, and a change
// of the shading past the display's step and the store's still is, by the factor it was before less
// the store's share.
import test from 'node:test'
import assert from 'node:assert/strict'
import { near } from '../../../../math/src/float/near.fixture.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { codeStepOf, DISPLAY_STEP_ERROR, quantizationError } from './colorSpaceWgsl.ts'
import {
  GUIDE_FORMATS as FORMATS,
  type GuideFormat,
  gridStepAt as stepAt,
} from './guide.fixture.ts'
import { LANE_ROWS_GUARANTEED, REJECT_SHADING_OVERSCAN } from './rejectionNetworkWgsl.ts'
import { FILTERING_WEIGHT } from './rejectionShared.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import {
  type Column,
  columnOf,
  inLockstep,
  onUniformTile,
  type Texel,
  TILE,
} from './rejectionNetwork.fixture.ts'

type Measure = {
  heldMeasured: (
    input: Column,
    history: Column,
    cellError: number[],
    relax: number[],
    relaxing: boolean,
  ) => { blend: number[] }
}

/** The 32-bit program of `format`'s guide, with the rejection of the last image's history as its
 *  entry makes it — the input and the history held to each other, then measured — a function of
 *  its own, the entry's text. */
const programOf = (format: GuideFormat) => {
  const program = wgslSource(rejectShadingShader(format))
  const hold =
    /let boxes=minMaxPairW3\(exposedInput,exposedHistory\);[\s\S]*?let measured=measureRejection\([^;]*\);/
      .exec(program)![0]
      .replace(/\/\/[^\n]*/g, '')
  const rows = `array<f32,${LANE_ROWS_GUARANTEED}>`
  return `${program}
fn heldMeasured(exposedInput:PxW3,exposedHistory:PxW3,cellError:${rows},relax:${rows},relaxing:bool)->Measured{
${hold}
 return measured;
}`
}

/** What the measure reads beyond the lane's: no flicker measure, no analysis view. */
const SCOPE = { view: { params: [0, 0, 0, 0], quality: [0, 0, 0, 0] } }
const NONE = Array<number>(LANE_ROWS_GUARANTEED).fill(0)

test('a history its store rounds is never rejected: the rejection keeps it whole at every texel of a smooth ramp, in deep shadow, mid grey and bright', () => {
  const levels = [0.05, 0.5, 0.9]
  for (const format of FORMATS) {
    // A level a channel, a ramp of a twentieth of a step a texel across and a thirtieth down: every
    // fraction of a step over the tile, a box of the input much narrower than a step.
    const input = (x: number, y: number) =>
      levels.map((level, c) => level + (0.047 * x + 0.031 * y + 0.3 * c) * stepAt(format, level))
    // The history: of the two grid points around the input, the farther — as far as its store may
    // hold it (`keptGuide`).
    const farther = (v: number) => {
      const step = stepAt(format, v)
      const below = Math.floor(v / step) * step
      return v - below >= below + step - v ? below : below + step
    }
    const tile = (value: (x: number, y: number) => number[]): Texel[] =>
      Array.from({ length: TILE * TILE }, (_, at) =>
        value(at % TILE, Math.floor(at / TILE)).map((g) => g * g),
      )
    const inputs = tile(input)
    const histories = tile((x, y) => input(x, y).map(farther))
    const blends = inLockstep<Measure, number[]>(
      programOf(format),
      ['heldMeasured'],
      SCOPE,
      (run, x, row) => {
        const own = (field: Texel[]) => columnOf(field, x, row)
        return run.heldMeasured(own(inputs), own(histories), NONE, NONE, false).blend
      },
    )
    const inner = (i: number) => i >= REJECT_SHADING_OVERSCAN && i < TILE - REJECT_SHADING_OVERSCAN
    let checked = 0
    blends.forEach((column, lane) => {
      const x = lane % TILE,
        row = Math.floor(lane / TILE) * LANE_ROWS_GUARANTEED
      column.forEach((blend, r) => {
        if (!inner(x) || !inner(row + r)) return
        assert.equal(blend, 1, `${format}: texel (${x}, ${row + r}) is rejected to ${blend}`)
        checked++
      })
    })
    assert.equal(checked, (TILE - 2 * REJECT_SHADING_OVERSCAN) ** 2)
  }
})

/** The rejection of a uniform history `history` against a uniform input `input`, in the
 *  measurement space, as the measure makes it with its clamp widened past the display's step by
 *  `error`: on a uniform tile every box is the value, every variation none. */
const uniformFactor = (input: number, history: number, error: number) => {
  const Q = DISPLAY_STEP_ERROR
  const clampError = Math.max(Math.max(Q, 0), 0 * (FILTERING_WEIGHT * 0.25)) + Q + error
  const clamped = Math.min(Math.max(history, input - clampError), input + clampError)
  const energy = Math.abs(clamped - history)
  const floor = 0 * FILTERING_WEIGHT + 2 * FILTERING_WEIGHT * Q
  const delta = Math.max(Math.abs(input - history), floor)
  return Math.min(Math.max(1 - energy * (1 / delta), 0), 1)
}

/** The rejection the program of `format` measures of a uniform history against a uniform input,
 *  with the history's error `guideError` of the program, or none where `withoutError`. */
const uniformBlend = (
  format: GuideFormat,
  input: number,
  history: number,
  withoutError = false,
) => {
  const { heldMeasured } = onUniformTile<Measure>(programOf(format), ['heldMeasured'], {
    ...SCOPE,
    ...(withoutError ? { guideError: (m: number[]) => m.map(() => 0) } : {}),
  })
  const column = (m: number) => Array.from({ length: LANE_ROWS_GUARANTEED }, () => [m, m, m])
  return heldMeasured(column(input), column(history), NONE, NONE, false).blend[0]
}

/** The history's error the measure widens by (`guideErrorWgsl`), as its literals hold it. */
const storeError = (format: GuideFormat, m: number) => {
  const step = Math.fround(codeStepOf(format)),
    relative = quantizationError(format)
  return format === 'rgb10a2unorm'
    ? step * (2 * Math.sqrt(m) + step)
    : Math.fround(relative * (2 + relative)) * m
}

test('without the history’s error the measure is the one before it, bit for bit, and with it the factor less the store’s share', () => {
  // Values of few bits, which every sum of the uniform tile holds exactly.
  for (const [input, history] of [
    [0.640625, 0.640625 + 3 * 2 ** -10],
    [0.25, 0.25 - 5 * 2 ** -12],
    [0.5, 0.5 + 40 * 2 ** -10],
    [0.015625, 0.015625 + 2 ** -12],
  ])
    for (const format of FORMATS) {
      assert.equal(
        uniformBlend(format, input, history, true),
        uniformFactor(input, history, 0),
        `${format}: ${input} against ${history}`,
      )
      // To the nine digits the shader's literals are written with: a share of the factor.
      const factor = uniformFactor(input, history, storeError(format, history))
      near(
        uniformBlend(format, input, history),
        factor,
        `${format}: ${input} against ${history}, with the store's error`,
        1e-8 * factor,
      )
    }
})

test('a change of the shading past the display’s step and the store’s is still rejected, by the factor it was before less the store’s share', () => {
  // Changes of the guide's own steps from a grid point, bright and mid grey, up and down: the least
  // the derivation says must be rejected, and a large one.
  for (const [format, level, steps] of [
    ['rgb10a2unorm', 0.8, 2],
    ['rgb10a2unorm', 0.8, -2],
    ['rgb10a2unorm', 0.5, 3],
    ['rgba16float', 0.8, 4],
    ['rgba16float', 0.8, -4],
    ['rgb10a2unorm', 0.8, 64],
    ['rgba16float', 0.5, 128],
  ] as const) {
    const step = stepAt(format, level)
    const g = Math.round(level / step) * step
    const input = g * g,
      history = (g + steps * step) ** 2
    const blend = uniformBlend(format, input, history)
    const before = uniformBlend(format, input, history, true)
    const where = `${format} at ${level}, ${steps} steps`
    assert.ok(blend < 1, `${where}: rejected to ${blend}`)
    // The store's share of the change, which the measure no longer counts against the history.
    const share = storeError(format, history) / Math.abs(history - input)
    near(blend - before, share, `${where}: ${blend} against ${before} before`, 1e-9)
    if (Math.abs(steps) >= 64) assert.ok(share < 0.03, `${where}: the store's share ${share}`)
  }
})
