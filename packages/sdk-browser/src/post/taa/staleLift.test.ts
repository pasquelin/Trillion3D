// The clamp's lift is measured on the history as it stands (#1598). A dark band the history holds
// over a floor the input shows lit — the contact shadow a block left where it stood — loses its lift
// the image the input no longer shows it, one texel wide or two, and the history update holds it to
// its box: it leaves the image at once. Measured on the history held onto the input first, the band
// was the input's value in the held history wherever it was two texels wide or less, the lift whole,
// and the update kept it past its box, fading at the history's rate: the stamps the contact shadow's
// GPU proof reads behind the block. What the input spans keeps the lift as it did: the band where
// the flicker error says the input swung across it, an edge shifted by a texel, the band where the
// thin geometry relaxes the box toward the history. The rejection itself is the one it was.
// The entry's own text from the histories held to each other to the measure, in 32 and 16 bits (the
// 16-bit program's arithmetic in double precision: its text is what is compared), the lanes of a
// band of the tile in lockstep, the field alike down it; the history update from the shipped text
// (`stillView.fixture.ts`).
// Mutants, each red here: the lift's offset taken of the held history
// (`standing[r]=heldHistory[r]-…`): the band keeps its lift; the lift's box not grown by the flicker
// error (`boxPast(false,filteredStanding…`): the band the input swung across loses it; the lift
// measured against the input's own value, not its box (`liftLo=-liftError[r]`,
// `liftHi=liftError[r]`): the shifted edge loses it; the lift's box relaxed toward the held
// history's (`standingHistory[r]=…+filteredOffset[r]`): the thin geometry's band loses it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
import { DISPLAY_STEP_ERROR, LUMA_TO_CHANNEL } from './colorSpaceWgsl.ts'
import { LANE_ROWS_GUARANTEED as ROWS, REJECT_SHADING_OVERSCAN } from './rejectionNetworkWgsl.ts'
import { inLockstep, TILE } from './rejectionNetwork.fixture.ts'
import { measureProgramOf } from './rejectionField.fixture.ts'
import { runImages, texture } from './stillView.fixture.ts'

type Measured = { blend: number[]; clampBlend: number[] }
type Measure = {
  heldMeasured: (
    input: number[][],
    history: number[][],
    cellError: number[],
    relax: number[],
    relaxing: boolean,
  ) => Measured
}
/** What a texel of the band measures: the rejection's blend and the clamp's lift. */
type Texel = { blend: number; lift: number }

/** The floor lit and the band's darkness in the measurement space, a grey each; the contrast. */
const LIT = 0.36
const BAND = 0.04
const CONTRAST = LIT - BAND
const Q = DISPLAY_STEP_ERROR

/** The 16-bit program's types, run in double precision. */
const SIXTEEN = {
  f16: builtins.f32,
  vec2h: builtins.vec2f,
  vec3h: builtins.vec3f,
  vec4h: builtins.vec4f,
}
const PROGRAMS = [
  { name: '32 bits', program: measureProgramOf('rgb10a2unorm'), scope: {} },
  { name: '16 bits', program: measureProgramOf('rgb10a2unorm', true), scope: SIXTEEN },
]

/** `program` with the clamp's lift measured as it was: on the history held to the input. */
function heldLift(program: string) {
  const call = 'measureRejection(exposedInput,heldInput,historyHeld,exposedHistory,'
  const was = 'measureRejection(exposedInput,heldInput,historyHeld,historyHeld,'
  assert.ok(program.includes(call), 'the measure is handed the history as it stands')
  return program.replaceAll(call, was)
}

type Field = (x: number) => number
/** What a band of lanes measures: the input and the history at each column, the flicker error and
 *  the thin geometry's relaxation every texel takes, none by default. */
interface Case {
  readonly input: Field
  readonly history: Field
  readonly error?: number
  readonly relax?: number
}
const lit: Field = () => LIT
/** A dark band from column `from` to `to` on the lit floor. */
function band(from: number, to: number): Field {
  return (x) => (x >= from && x <= to ? BAND : LIT)
}

/** A place of the tile held within the band's rows and the tile's columns: its cell. */
function cellOf(x: number, y: number, s: number) {
  const row = Math.min(Math.max(y, 0), ROWS - 1)
  const column = Math.min(Math.max(x, 0), TILE - 1)
  return s * TILE * TILE + row * TILE + column
}

/**
 * The rejection's blend and the clamp's lift at each column of a band of the tile, alike down it,
 * where the level rejects by the flicker when the case hands an error, the store's error left out
 * (`guideError` none): the band's lanes run together, the network's rows read within the band's.
 */
function columnsOf(program: string, scope: object, at: Case) {
  const column = (field: Field, x: number) => {
    const v = field(x)
    return Array.from({ length: ROWS }, () => [v, v, v])
  }
  const each = (v: number) => Array<number>(ROWS).fill(v)
  const view = { params: [0, 0, 0, 0], quality: [at.error === undefined ? 0 : 1, 0, 0, 0] }
  const noError = (m: number[]) => m.map(() => 0)
  const reads = { ...scope, view, guideError: noError, networkAt: cellOf }
  const lanes = Array.from({ length: TILE }, (_, x) => ({ x, row: 0 }))
  const errors = each(at.error ?? 0)
  const relax = each(at.relax ?? 0)
  const relaxing = at.relax !== undefined
  const measure = (run: Measure, x: number): Texel => {
    const input = column(at.input, x)
    const history = column(at.history, x)
    const found = run.heldMeasured(input, history, errors, relax, relaxing)
    for (const rows of [found.blend, found.clampBlend]) {
      assert.ok(
        rows.every((v) => v === rows[0]),
        `column ${x}: rows alike`,
      )
    }
    return { blend: found.blend[0], lift: found.clampBlend[0] }
  }
  return inLockstep<Measure, Texel>(program, ['heldMeasured'], reads, measure, lanes)
}

/** The columns a workgroup writes. */
const FIRST = REJECT_SHADING_OVERSCAN
const INNER = Array.from({ length: TILE - 2 * FIRST }, (_, k) => k + FIRST)
/** The band's first column; the bands one and two texels wide. */
const AT = 14
const WIDTHS = [1, 2] as const

/**
 * The lift of a band `width` texels wide from `AT` over the lit floor, derived. The floor's box is
 * its value, the clamp error twice the display's step `Q`, the box's size `Q/2`; the band's offset
 * −C is blurred to −C/2 over it and −C/4 beside it (one wide), to −3C/4 and −C/4 (two wide). The
 * share the box keeps of an offset −o is `2Q/o`: `4Q/C`, `8Q/C`, `8Q/3C`. Alike down the band, the
 * median is the middle of three columns' and the lift the least of three medians.
 */
function bandLift(width: 1 | 2, x: number) {
  const beside = (8 * Q) / CONTRAST
  const over = width === 1 ? beside : (8 * Q) / (3 * CONTRAST)
  const far = AT - 2
  const last = AT + width + 1
  if (x < far || x > last) return 1
  return width === 2 && (x === far || x === last) ? beside : over
}

const near = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual}, derived ${expected}`)

/** What a test asserts of the band's columns measured `found`, the band `width` wide, by `name`. */
type Check = (found: Texel[], width: 1 | 2, name: string) => void
/** Over each program and band width, what `check` asserts of the band measured with `at`. */
function overBands(at: Pick<Case, 'error' | 'relax'>, check: Check) {
  for (const { name, program, scope } of PROGRAMS) {
    for (const width of WIDTHS) {
      const history = band(AT, AT + width - 1)
      check(columnsOf(program, scope, { input: lit, history, ...at }), width, name)
    }
  }
}

test('a dark band one or two texels wide the input no longer shows loses the clamp’s lift; the rejection keeps the history as it did', () => {
  overBands({}, (found, width, name) => {
    for (const x of INNER) {
      const where = `${name}, ${width} wide, column ${x}`
      near(found[x].lift, bandLift(width, x), `${where}: lift`)
      assert.equal(found[x].blend, 1, `${where}: the rejection`)
    }
  })
  // Measured on the history held to the input, the band is the floor: its lift whole.
  const held = heldLift(PROGRAMS[0].program)
  for (const width of WIDTHS) {
    const was = columnsOf(held, {}, { input: lit, history: band(AT, AT + width - 1) })
    for (const x of INNER) {
      assert.equal(was[x].lift, 1, `held, ${width} wide, column ${x}`)
    }
  }
})

test('the history update then holds the band to its box: the image the input no longer shows it, its pixels are the floor’s', () => {
  const FLOOR = [0.6, 0.6, 0.6, 1]
  const DARK = [0.2, 0.2, 0.2, 1]
  // The band over history pixels 6 and 7, render texel 3 of a history twice the render a side.
  const from = {
    color: texture(16, 8, (x) => (x === 6 || x === 7 ? DARK : FLOOR)),
    validity: texture(16, 8, () => [1, 0, 0, 0]),
  }
  const imageAt = (lift: number) => {
    const { colours } = runImages({
      history: [16, 8],
      render: [8, 4],
      scene: () => FLOOR,
      words: [1, lift, 1 - lift, 0],
      colour: FLOOR,
      validity: 1,
      from,
      pixels: Array.from({ length: 16 }, (_, x) => [x, 3] as const),
      images: 1,
    })
    return colours[0]
  }
  const now = imageAt(bandLift(1, AT))
  const whole = imageAt(1)
  for (const x of [6, 7]) {
    assert.ok(Math.abs(now[x][0] - FLOOR[0]) < 0.025, `pixel ${x}: ${now[x][0]}, the floor’s`)
    assert.ok(whole[x][0] < (DARK[0] + FLOOR[0]) / 2, `pixel ${x}, lift whole: ${whole[x][0]}`)
  }
})

test('where the input swung across the band over its last images, the band keeps its lift as it did', () => {
  // A flicker error whose spread (`LUMA_TO_CHANNEL` times it) is the band's contrast: the box grown
  // to it holds the band's filtered offset, −C/2 or −3C/4.
  overBands({ error: CONTRAST / LUMA_TO_CHANNEL }, (found, width, name) => {
    for (const x of INNER) {
      assert.equal(found[x].lift, 1, `${name}, ${width} wide, column ${x}: lift`)
      assert.equal(found[x].blend, 1, `${name}, ${width} wide, column ${x}: the rejection`)
    }
  })
})

test('an edge shifted by a texel between the history and the input keeps its lift as it did', () => {
  // The history lit up to column 14, the input up to 15: the filtered offset −C/4, −C/2, −C/4 at
  // 14 to 16 lies on the bounds of the input's filtered box there.
  const EDGE = 15
  const input: Field = (x) => (x <= EDGE ? LIT : BAND)
  const history: Field = (x) => (x < EDGE ? LIT : BAND)
  for (const { name, program, scope } of PROGRAMS) {
    const found = columnsOf(program, scope, { input, history })
    for (const x of INNER) {
      assert.equal(found[x].lift, 1, `${name}, column ${x}: lift`)
      assert.equal(found[x].blend, 1, `${name}, column ${x}: the rejection`)
    }
  }
})

test('where the thin geometry relaxes the box, the band keeps its lift as it did: the box moves toward the history as it stands', () => {
  overBands({ relax: 1 }, (found, width, name) => {
    for (const x of INNER) {
      assert.equal(found[x].lift, 1, `${name}, ${width} wide, column ${x}: lift`)
      assert.equal(found[x].blend, 1, `${name}, ${width} wide, column ${x}: the rejection`)
    }
  })
})
