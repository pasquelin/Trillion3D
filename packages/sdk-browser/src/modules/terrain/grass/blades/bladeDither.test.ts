// The near blades coming and going, drawn (`bladeWgsl.ts`, its twin `blade.ts`): the fifth range's
// pipeline cuts a blade's pixel where the image's blue noise falls under the share it is not yet
// drawn by — the coverage a temporal pass averages, its size never changed —; the others but the
// tufts' cards discard nothing, so their early depth test holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { functionsOf } from '../../../../materials/texture/shaderRule.fixture.ts'
import { BLADE_DRAW_BINDINGS, BLADE_DRAW_WGSL, bladeDitherCutWgsl } from './bladeWgsl.ts'
import { bladeDitherCut } from './blade.ts'
import { BLADE_DITHER_RANGE } from './seedWgsl.ts'

/** The text of entry or function `name` of the raster's program, to its closing brace. */
const body = (name: string) => functionsOf(String(BLADE_DRAW_WGSL), [name])

test("a pixel of a coming blade is cut where the image's blue noise falls under its share gone", () => {
  for (const eye of [0, 1, 2])
    for (const frame of [0, 5, 77]) {
      const noise = (pixel: number[], f: number) =>
        ((pixel[0]! * 7 + pixel[1]! * 13 + f * 3) % 32) / 32
      const run = shaderRun<{ bladeDitherCut(pixel: number[], gone: number): boolean }>(
        wgslModule(bladeDitherCutWgsl),
        ['bladeDitherCut'],
        {
          graphFrame: { clock: [0, 0, 0, 0], eye: [0, 0, 0, eye], before: [0, 0, 0], frame },
          blueNoiseScalar: noise,
        },
      )
      let cut = 0
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++)
          for (const gone of [0, 0.1, 0.5, 0.9, 1]) {
            const pixel = [x + 0.5, y + 0.5]
            const want = bladeDitherCut(pixel, gone, eye, frame, noise)
            assert.equal(run.bladeDitherCut(pixel, gone), want, `${pixel} ${gone}`)
            if (gone === 0) assert.equal(want, false, 'a blade drawn whole is never cut')
            if (gone === 1) assert.equal(want, true, 'a blade gone is cut everywhere')
            if (gone === 0.5 && want) cut++
          }
      // With the noise, about half the pixels of a half-drawn blade; without it, all of them.
      if (eye > 0) assert.ok(cut > 16 && cut < 48, `${cut} of 64 cut`)
      else assert.equal(cut, 64)
    }
})

test('the fifth range and the tufts alone discard: the others keep their early depth test', () => {
  assert.doesNotMatch(body('bladeFragment'), /discard/)
  assert.doesNotMatch(body('bladeSurface'), /discard/)
  assert.match(body('bladeFragmentDithered'), /if\(bladeDitherCut\([^)]*\)\)\{discard;\}/)
  assert.doesNotMatch(String(BLADE_DRAW_WGSL), /frag_depth/)
  // Its vertices read the share gone and the colour's fade apart, fifteenths each (`bladeTint`).
  assert.match(
    body('bladeVertex'),
    new RegExp(
      `if\\(BLADE_RANGE==${BLADE_DITHER_RANGE}u\\)\\{let top=r\\.tint>>24u;gone=f32\\(top>>4u\\)/15\\.0;tint\\.a=f32\\(top&15u\\)/15\\.0;\\}`,
    ),
  )
  // The frame and the noise it is cut by are bound.
  assert.match(
    String(BLADE_DRAW_WGSL),
    new RegExp(`@binding\\(${BLADE_DRAW_BINDINGS.frame}\\) var<uniform> graphFrame`),
  )
  assert.match(
    String(BLADE_DRAW_WGSL),
    new RegExp(`@binding\\(${BLADE_DRAW_BINDINGS.noise}\\) var blueNoiseMask`),
  )
})

test('with no temporal pass to average it, the cut holds still: the noise walks only where the frames are blended', () => {
  const noise = (pixel: number[], f: number) => ((pixel[0]! * 7 + pixel[1]! * 13 + f * 3) % 32) / 32
  const pattern = (eye: number, frame: number) => {
    const run = shaderRun<{ bladeDitherCut(pixel: number[], gone: number): boolean }>(
      wgslModule(bladeDitherCutWgsl),
      ['bladeDitherCut'],
      {
        graphFrame: { clock: [0, 0, 0, 0], eye: [0, 0, 0, eye], before: [0, 0, 0], frame },
        blueNoiseScalar: noise,
      },
    )
    const cuts: boolean[] = []
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const want = bladeDitherCut([x + 0.5, y + 0.5], 0.5, eye, frame, noise)
        assert.equal(run.bladeDitherCut([x + 0.5, y + 0.5], 0.5), want)
        cuts.push(want)
      }
    return cuts.join()
  }
  // The noise bound, no temporal pass: one pattern image after image.
  assert.equal(pattern(1, 5), pattern(1, 6))
  assert.equal(pattern(1, 5), pattern(1, 77))
  // Blended by a temporal pass: it walks.
  assert.notEqual(pattern(2, 5), pattern(2, 6))
})
