// A road pixel's bounce light through the images (#1598), the pure part: the instrument asked; its two programs assembling over
// the engine at hand (every name they call declared: the pick's entry on the integration's own program); the frames word decoded as
// the engine packs it (`spFramesOf`, the set-aside bit); the share that moves as the engine's (`spFastAmount`); the occlusion's own
// count kept or cut; a direction's history word as the probe filter writes it (`spHistoryWord`), and a probe's directions said from
// their words; and the occlusion's word as the engine packs it (`spBentPack`). Mutants, each red here: a field read at another shift;
// the fifteenth code read as fifteen images, not the longest; the amount's fifth for nothing left out; a count kept read as cut; a
// direction's images read off three bits, or its last code as fifteen images, not the longest; its mark read off the hit; the bent
// word's amount read off another field's bits; the pick calling a function the engine no longer holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../packages/sdk-browser/src/materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../packages/math/src/wgsl/assemble.ts'
import { assertProgramAssembles } from '../../../packages/sdk-browser/src/gpu/core/wgslNames.fixture.ts'
import { integrateShader } from '../../../packages/sdk-browser/src/lighting/bounce/screen/integratePassWgsl.ts'
import { SP_BENT_WGSL } from '../../../packages/sdk-browser/src/lighting/bounce/screen/historyWgsl.ts'
import { SP_DIRECTION_WORD } from '../../../packages/sdk-browser/src/lighting/bounce/screen/probeFilterWgsl.ts'
import { readInstrument } from './vanPoseReport.ts'
import { PICK_WGSL, historyWgsl } from './bouncePixelWgsl.ts'
import {
  BOUNCE_AT,
  BOUNCE_WORDS,
  bentAmount,
  bounceLines,
  directionWord,
  fastAmount,
  framesWord,
  occlusionVerdict,
} from './bouncePixelReport.ts'

/** A frames word as the temporal pass writes it: the frames code, the amount, the occlusion's code, set aside. */
const word = (frames: number, amount: number, occlusion: number, aside = false) =>
  (frames | (Math.ceil(amount * 15) << 4) | (occlusion << 8) | (aside ? 1 << 20 : 0)) >>> 0

test('the bounce pixel is asked by its display pixel, at the segments named', () => {
  assert.deepEqual(readInstrument('bounce-pixel:1300,1000', 'far 005'), {
    kind: 'bounce-pixel',
    pixel: [1300, 1000],
    at: ['far 005'],
  })
  for (const kind of ['bounce-pixel', 'bounce-pixel:1', 'bounce-pixel:1,2:3'])
    assert.throws(() => readInstrument(kind, 'a'), /BENCH_INSTRUMENT/, kind)
})

test('the pick’s entry assembles on the integration’s own program, and the history’s on its own, with and without the bent normal', () => {
  for (const [integrate, classified] of [
    [1, true],
    [2, true],
    [1, false],
  ] as const) {
    const code = integrateShader(1, integrate, 0, [4, 2], false, false, 1, classified)
    assertProgramAssembles(`${code}\n${PICK_WGSL}`, 'bouncePick', `integrate ${integrate}`)
  }
  for (const bent of [false, true]) assertProgramAssembles(historyWgsl(bent), 'bounceHistory')
})

test('the frames word reads as the temporal pass packs it: the fifteenth code the longest history', () => {
  const w = framesWord(word(7, 0.4, 15, true), 32)
  assert.deepEqual(
    [w.code, w.frames, w.amount, w.occlusionCode, w.occlusion, w.aside, w.none],
    [7, 7, 6 / 15, 15, 32, true, false],
  )
  assert.equal(framesWord(word(15, 0, 0), 32).frames, 32, 'the last code: the longest')
  assert.equal(
    framesWord(word(6, 0, 0), 8).frames,
    3.2,
    'a history of eight: its share of the fifteen codes',
  )
  assert.equal(framesWord(0, 32).none, true)
})

test('the share that moves is the engine’s', () => {
  const { spFastAmount } = shaderRun<{ spFastAmount: (moving: number) => number }>(
    integrateShader(1, 1, 0, [4, 2], false, false, 1, true),
    ['spFastAmount'],
    { sp: { motion: [0.005, 10, 0.9, 0] } },
  )
  for (const moving of [0, 0.01, 0.02, 0.03, 0.05, 0.08, 0.1, 0.5])
    assert.ok(Math.abs(fastAmount(moving, 10, 0.9) - spFastAmount(moving)) < 1e-12, `${moving}`)
})

test('the verdict says the occlusion’s own count kept whole, or cut and by how much', () => {
  const at = (now: number, last: number) =>
    occlusionVerdict(framesWord(now, 32), framesWord(last, 32), 32)
  // The last image held 14 codes of a history of 32 (14 images): one more, 15.
  assert.match(at(word(15, 0, 15), word(15, 0, 14)), /kept whole \(15\.0\)/)
  // Held at 6 codes, one more image: 7 codes.
  assert.match(at(word(15, 0.9, 7), word(15, 0, 6)), /kept whole/)
  // Cut to 2 codes where it would hold 7.
  assert.match(at(word(15, 0.9, 2), word(15, 0, 6)), /CUT by 5 codes/)
  assert.match(at(0, word(15, 0, 14)), /nothing kept/)
  assert.match(at(word(1, 0, 1), 0), /the last image kept nothing/)
})

test('a direction’s history word reads as the probe filter writes it: its hit, its images in four bits, a mover’s mark', () => {
  for (const longest of [10, 30]) {
    const { spHistoryWord, spWordImages, spWordHit, spWordMover } = shaderRun<{
      spHistoryWord: (hit: number, images: number, mover: boolean) => number
      spWordImages: (word: number) => number
      spWordHit: (word: number) => number
      spWordMover: (word: number) => boolean
    }>(
      wgslModule(SP_DIRECTION_WORD),
      ['spHistoryWord', 'spWordImages', 'spWordHit', 'spWordMover'],
      { sp: { counts: [longest, 0, 0, 0] } },
    )
    for (const [hit, images, mover] of [
      [0, 1, false],
      [37, 6, true],
      [127, longest, false],
      [12, 0, true],
    ] as const) {
      const alpha = spHistoryWord(hit, images, mover)
      const read = directionWord(alpha, longest)
      assert.deepEqual(
        [read.hit, read.images, read.mover],
        [spWordHit(alpha), spWordImages(alpha), spWordMover(alpha)],
        `longest ${longest}: hit ${hit}, ${images} images, mover ${mover}`,
      )
      assert.equal(read.mover, mover)
    }
  }
})

// Mutants, each red: in `bouncePixelReport.ts`, the last code read as fifteen images (`images: code === WORD_CODES ? longest : code`
// as `images: code`), the texels that hold none counted (`texels.filter((t) => t.images > 0)` as `texels`), the most read as the
// fewest (`maxOf(images)` as `minOf(images)`).
test('a probe’s line says its directions as the filter means their words: those that hold a history, their images, a mover’s marks', () => {
  const words = new Uint32Array(BOUNCE_WORDS)
  const alphas = new Float32Array(words.buffer)
  words[BOUNCE_AT.longest] = 10
  words[BOUNCE_AT.side] = 2
  // The first probe's four directions: three images, the longest's code, a mover's one image, none.
  alphas.set([20 * 16 + 3, 20 * 16 + 15, -(20 * 16 + 1), 0], BOUNCE_AT.directions)
  const read = { words, error: null, pixel: [0, 0], cell: [0, 0], canvas: [1, 1] }
  const first = bounceLines('image 1', [0, 0], read).find((line) => line.includes('probe 1 '))
  const said = "its directions: 3 of 4 hold a history, 4.7 images (1.0 to 10.0), 1 a mover's"
  assert.ok(first?.endsWith(said), `${first}`)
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
