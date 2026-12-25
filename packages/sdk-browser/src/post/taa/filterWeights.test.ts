// A pixel no sample of the image falls on keeps its history whole while the view moves, where the water told the pixel's place: the
// image's weight there is zero, not a residue (#1774). The 16-bit programs hold 0.9 and 1.9 rounded or cut, as the device likes; the sum
// of them in `taaAlignment` leaves 2^-11 of a weight that is none, which the update takes for a new sample: the history of every such
// pixel that slides is thrown away, and its image dotted. Any other pixel keeps that sum, and its image to the bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { halfRound } from '../../../../math/src/float/half.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { HALF_PRECISION } from './colorSpaceWgsl.ts'
import { taaAlignmentToldWgsl } from './filterWeights.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { type HistoryFrame, runImages } from './stillView.fixture.ts'

/** The 11 bits of a half float's fraction. */
const cut = (v: number) => {
  const step = 2 ** (Math.floor(Math.log2(v)) - 10)
  return Math.floor(v / step) * step
}

const HELD = { rounded: halfRound, cut }
/** `text` with the kernel's two constants as a device holds them in 16 bits. */
const inHalf = (text: string, held: (v: number) => number) =>
  text.replace(/\b(0\.9|1\.9)\b/g, (v) => held(Number(v)).toFixed(20))

type Weights = {
  taaAlignmentH(d2: number): number
  taaAlignmentToldH(d2: number, told: boolean): number
}

for (const [how, held] of Object.entries(HELD))
  test(`the image weighs nothing one footprint from its sample and past it where the water told its place, as ever elsewhere, the constants ${how} to 16 bits`, () => {
    const text = inHalf(wgslSource(wgslProgram('', [taaAlignmentToldWgsl(HALF_PRECISION)])), held)
    const { taaAlignmentH, taaAlignmentToldH } = shaderRun<Weights>(
      text,
      ['taaAlignmentH', 'taaAlignmentToldH'],
      {},
    )
    for (const d2 of [1, 1.5, 8])
      assert.equal(taaAlignmentToldH(d2, true), 0, `${d2} footprints, squared`)
    assert.equal(taaAlignmentToldH(0, true), 1)
    for (let d2 = 0; d2 < 2; d2 += 1 / 64)
      assert.equal(taaAlignmentToldH(d2, false), taaAlignmentH(d2), `${d2}, no place told`)
  })

/** The image a view that slides draws of fine lines, its last history: `program` where the water told no place. */
function drySlide(program: string) {
  const pixels = Array.from(
    { length: 96 },
    (_, i) => [8 + (i % 24), 6 + Math.floor(i / 24)] as const,
  )
  let from: HistoryFrame | undefined
  const shown: number[][][] = []
  for (let n = 0; n < 12; n++) {
    const { colours, last } = runImages(
      {
        history: [40, 16],
        render: [10, 4],
        scene: (x) => {
          const v = Math.abs((x + 0.13 * n) % 1.7) < 0.5 ? 0.05 : 0.6
          return [v, v, v, 1]
        },
        stubs: { place: { load: () => [0, 1, 0, 0] } },
        vector: [(2 * -0.13) / 10, 0],
        words: [1, 1, 0, 0],
        colour: [0.3, 0.3, 0.3, 1],
        validity: 0,
        fresh: !n,
        from,
        first: n,
        images: 1,
        pixels,
      },
      program,
    )
    from = last
    shown.push(colours[0]!.map((c) => [...c]))
  }
  return shown
}

for (const [how, held] of Object.entries(HELD))
  test(`a pixel the water told no place of is drawn to the bit as by the program of a scene without water, the constants ${how} to 16 bits`, () => {
    const of = (placed: boolean) =>
      inHalf(taaResolveShader(false, undefined, { placed, precision: HALF_PRECISION }), held)
    const [dry, plain] = [of(true), of(false)]
    assert.doesNotMatch(plain, /Told|bent|slope/, 'a scene without water runs none of it')
    assert.deepEqual(drySlide(dry), drySlide(plain))
    const mended = dry.replace(/,told\.z!=0\.0\)\*hysteresis/g, ',true)*hysteresis')
    assert.notDeepEqual(drySlide(mended), drySlide(plain), 'the weight mended there too is told')
  })
