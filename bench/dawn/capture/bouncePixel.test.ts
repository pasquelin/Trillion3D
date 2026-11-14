// A road pixel's bounce light through the images (#1598), the pure part: the instrument asked; the
// frames word decoded as the engine packs it (`spFramesOf`, the hold and the set-aside bit); the fast
// update's amount as the engine's (`spFastAmount`); which gate cut the history; and the occlusion's
// word as the engine packs it (`spBentPack`). Mutants, each red here: a field read at another shift;
// the fifteenth code read as fifteen images, not the longest; the amount's fifth for nothing left out;
// the cap taken from this image's amount alone, not the last's held; the pre-blur's verdict given
// within a code of the cap; the bent word's amount read off another field's bits.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../packages/sdk-browser/src/materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../packages/math/src/wgsl/assemble.ts'
import { integrateShader } from '../../../packages/sdk-browser/src/lighting/bounce/screen/integratePassWgsl.ts'
import { SP_BENT_WGSL } from '../../../packages/sdk-browser/src/lighting/bounce/screen/historyWgsl.ts'
import { readInstrument } from './vanPoseReport.ts'
import { bentAmount, fastAmount, framesWord, historyVerdict } from './bouncePixelReport.ts'

/** A frames word as the temporal pass writes it: the frames code, the amount, the occlusion's code, set aside, the hold. */
const word = (frames: number, amount: number, occlusion: number, aside = false, hold = 0) =>
  (frames |
    (Math.ceil(amount * 15) << 4) |
    (occlusion << 8) |
    (aside ? 1 << 20 : 0) |
    (hold << 29)) >>>
  0

test('the bounce pixel is asked by its display pixel, at the segments named', () => {
  assert.deepEqual(readInstrument('bounce-pixel:1300,1000', 'far 005'), {
    kind: 'bounce-pixel',
    pixel: [1300, 1000],
    at: ['far 005'],
  })
  for (const kind of ['bounce-pixel', 'bounce-pixel:1', 'bounce-pixel:1,2:3'])
    assert.throws(() => readInstrument(kind, 'a'), /BENCH_INSTRUMENT/, kind)
})

test('the frames word reads as the temporal pass packs it: the fifteenth code the longest history', () => {
  const w = framesWord(word(7, 0.4, 15, true, 3), 32)
  assert.deepEqual(
    [w.code, w.frames, w.amount, w.occlusion, w.aside, w.hold, w.none],
    [7, 7, 6 / 15, 32, true, 3, false],
  )
  assert.equal(framesWord(word(15, 0, 0), 32).frames, 32, 'the last code: the longest')
  assert.equal(
    framesWord(word(6, 0, 0), 8).frames,
    3.2,
    'a history of eight: its share of the fifteen codes',
  )
  assert.equal(framesWord(0, 32).none, true)
})

test('the fast update’s amount is the engine’s', () => {
  const { spFastAmount } = shaderRun<{ spFastAmount: (moving: number) => number }>(
    integrateShader(1, 1, 0, [4, 2], false, false, 1, true),
    ['spFastAmount'],
    { sp: { motion: [0.005, 10, 0.9, 0] } },
  )
  for (const moving of [0, 0.01, 0.02, 0.03, 0.05, 0.08, 0.1, 0.5])
    assert.ok(Math.abs(fastAmount(moving, 10, 0.9) - spFastAmount(moving)) < 1e-12, `${moving}`)
})

test('the verdict names the gate: the fast update’s cap, the pre-blur’s box giving way, a cut past it, a history kept whole', () => {
  const at = (now: number, last: number) =>
    historyVerdict(framesWord(now, 32), framesWord(last, 32), 32, 0.9)
  // The last image kept 14 at an amount of a third: free 15, its cap (1 − 1/3) · 32 ≈ 21.3: whole.
  assert.match(at(word(15, 1 / 3, 15), word(14, 0, 14)), /kept whole/)
  // An amount of 0.8: the cap 6.4, the code 6.
  assert.match(at(word(6, 0.8, 6), word(14, 0, 14)), /THE FAST UPDATE cut it/)
  // The amount of the last image held: this image's none, the last's 0.8.
  assert.match(at(word(6, 0, 6), word(14, 0.8, 14)), /THE FAST UPDATE cut it/)
  // The pre-blur held: 15 kept where the cap was 6.
  assert.match(at(word(15, 0.8, 15), word(14, 0, 14)), /THE PRE-BLUR held/)
  // Cut to two where the cap kept six: the box, the change or the hold.
  assert.match(at(word(2, 0.8, 2), word(14, 0, 14)), /CUT PAST THE FAST UPDATE by 4 codes/)
  assert.match(at(0, word(14, 0, 14)), /nothing kept/)
  assert.match(at(word(1, 0, 1), 0), /the last image kept nothing/)
})

test('the occlusion reads as the engine packs it: the bent word’s amount, the length of its vector', () => {
  const { spBentPack } = shaderRun<{ spBentPack: (v: number[]) => number }>(
    wgslModule(SP_BENT_WGSL),
    ['spBentPack'],
    {},
  )
  for (const v of [
    [0, 0.6, 0],
    [0.3, -0.2, 0.5],
    [-0.7, 0, -0.1],
  ])
    assert.ok(Math.abs(bentAmount(spBentPack(v)) - Math.hypot(...v)) < 3e-3, `${v}`)
})
