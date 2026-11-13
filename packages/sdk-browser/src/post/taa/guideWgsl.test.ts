// The shading history the shading rejection keeps (`guideWgsl.ts`), run in JavaScript from the
// shipped text: where its rounding draws, that the rounding averages to the value, that a constant
// input brings it to the two grid points around it and keeps it there, frozen sequences or not, that
// a half float target is handed a half float, and that the 16-bit program keeps it in 32 bits. The
// draw is an integer hash of the point the program hands `frameRandom` (the shader's own hash
// multiplies 32-bit words a run in doubles does not wrap); the store's rounding is made here as the
// target makes it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fromHalf, toHalf } from '../../../../math/src/float/half.ts'
import { near } from '../../../../math/src/float/near.fixture.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { codeStepOf } from './colorSpaceWgsl.ts'
import {
  GUIDE_FORMATS as FORMATS,
  type GuideFormat,
  gridStepAt as stepAt,
  guideErrorOf,
} from './guide.fixture.ts'
import { REJECT_SHADING_STRIDE } from './rejectionNetworkWgsl.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'

/** A draw in [0, 1) of an integer point: its words mixed, then an integer hash's finish. */
const drawOf = (x: number, y: number, slot: number) => {
  let h = (Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(slot, 0xcb1ab31f)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32
}

/** What the target keeps of a value written to it: a normalised channel the nearest code, a half
 *  float the value cut toward zero to ten bits of mantissa — the roundings its dither is made for
 *  (`ditherUnorm`, `ditherFloat`). */
const stored = (format: GuideFormat, value: number[]) =>
  value.map((v) => {
    if (format === 'rgb10a2unorm') {
      const codes = Math.round(1 / codeStepOf(format))
      return Math.round(Math.min(Math.max(v, 0), 1) * codes) / codes
    }
    if (v <= 0) return 0
    const step = stepAt(format, v)
    return Math.floor(v / step) * step
  })

/** The linear exposed colour whose perceptual value is `g` (`perceptualToLinear`). */
const linearOf = (g: number) => (0.17 * g) / (1 - g)

/** The value the program of `format` hands its target at grid texel `g` in image `image` (its draw
 *  index, and the noise clock's unless the sequences are `frozen`): `keptGuide`'s. */
const keptOf = (format: GuideFormat, frozen = false) => {
  const view = { jitter: [0, 0, 0, 0], draws: [0, 0, 0, 0] }
  const { keptGuide } = shaderRun<{
    keptGuide: (input: number[], history: number[], taken: number, g: number[]) => number[]
  }>(rejectShadingShader(format), ['keptGuide'], {
    view,
    frameRandom: (p: number[], slot: number) => [
      drawOf(p[0], p[1], slot),
      drawOf(p[1], p[0], slot),
    ],
  })
  return (input: number[], history: number[], taken: number, g: number[], image: number) => {
    // The uniform as the frame writes it (`guideDrawOf`): the draw index is the noise clock's,
    // which a session that freezes its temporal sequences holds at zero.
    const noise = frozen ? 0 : image
    view.jitter = [0, 0, noise, noise % 8]
    view.draws = [image, 0, 0, 0]
    return keptGuide(input, history, taken, g)
  }
}

/** The guide of `format` as the program keeps it: what its target holds of `keptOf`'s value. */
const keeperOf = (format: GuideFormat, frozen = false) => {
  const kept = keptOf(format, frozen)
  return (input: number[], history: number[], taken: number, g: number[], image: number) =>
    stored(format, kept(input, history, taken, g, image))
}

test('the shading history rounds by a draw of its own grid texel and image: the same place of two workgroups rounds apart, and a texel’s rounding averages to the value', () => {
  for (const format of FORMATS) {
    const keep = keeperOf(format)
    // A grid point in [0.5, 1), where the half float's step is 2^-11.
    const base = stored(format, [0.625])[0]
    const step = stepAt(format, base)
    // Taken whole, the history is the input rounded: half a step past the grid point, it rounds up
    // or down by the draw alone.
    const halfway = Array(3).fill(linearOf(base + step / 2))
    const roundings = (g: number[]) =>
      Array.from({ length: 64 }, (_, n) => keep(halfway, [base, base, base], 1, g, n + 1)[0])
    const at = roundings([7, 9])
    const across = roundings([7 + REJECT_SHADING_STRIDE, 9]),
      down = roundings([7, 9 + REJECT_SHADING_STRIDE])
    assert.notDeepEqual(across, at, `${format}: a workgroup across`)
    assert.notDeepEqual(down, at, `${format}: a workgroup down`)
    // Unbiased over the images at one texel: an odd sixteenth of a step past the grid point, a
    // sixteenth from every mean eight draws met again can make.
    for (let k = 0; k < 8; k++) {
      const value = base + ((2 * k + 1) / 16) * step
      const input = Array(3).fill(linearOf(value))
      const images = 4096
      let sum = 0
      for (let n = 1; n <= images; n++) sum += keep(input, [base, base, base], 1, [11, 5], n)[0]
      assert.ok(
        Math.abs(sum / images - value) < 0.05 * step,
        `${format}, ${2 * k + 1}/16 of a step: the mean is ${(sum / images - base) / step} of it`,
      )
    }
  }
})

/** The history of each format kept from eight steps away over 1400 images of a constant input, at
 *  16 texels and three levels, held to the two grid points around the input from the 1000th on;
 *  `frozen`, the noise clock held at zero (`keptOf`). */
const reachesTheInput = (frozen: boolean) => {
  // The share a whole history takes the image at, at half the display's side (`view.rates.y`).
  const share = 1 / 65
  for (const format of FORMATS) {
    const keep = keeperOf(format, frozen)
    for (let texel = 0; texel < 16; texel++) {
      const g = [3 + 7 * texel, 2 + 5 * texel]
      // A level a channel, at fractions of a step that differ by texel and channel.
      const target = [0.05, 0.5, 0.9].map(
        (level, c) => level + ((0.37 * texel + 0.29 * c) % 1) * stepAt(format, level),
      )
      const input = target.map(linearOf)
      const away = texel % 2 ? 8 : -8
      let history = stored(
        format,
        target.map((v) => v + away * stepAt(format, v)),
      )
      for (let image = 1; image <= 1400; image++) {
        history = keep(input, history, share, g, image)
        if (image > 1000)
          history.forEach((h, c) =>
            assert.ok(
              Math.abs(h - target[c]) < stepAt(format, Math.max(h, target[c])),
              `${format}${frozen ? ', frozen' : ''}, texel ${g}, channel ${c}, image ${image}: ${(h - target[c]) / stepAt(format, target[c])} steps off`,
            ),
          )
      }
    }
  }
}

test('a constant input brings the shading history from eight steps away to the two grid points around it and keeps it there, in deep shadow, mid grey and bright', () => {
  reachesTheInput(false)
})

// A session that freezes its temporal sequences holds the noise clock at zero: drawn by it, a texel
// met one draw at every image and its history stopped short of the input, up to the share's inverse
// in steps, partly rejected for good. The draw index runs on all the same (`guideDrawOf`).
test('with the temporal sequences frozen, the shading history from eight steps away still reaches the two grid points around a constant input and stays there', () => {
  reachesTheInput(true)
})

// WGSL leaves the rounding of a conversion to a narrower float to the device: the program cuts the
// value itself, so a half float target holds what it is handed, on every device.
test('the half float history is handed to its target as a half float already, rounded by its own draw', () => {
  const kept = keptOf('rgba16float')
  // Levels across six binades, at fractions of a step that differ from one to the next.
  for (let n = 0; n < 256; n++) {
    const level = 0.02 + (0.97 * n) / 256
    const value = kept(Array(3).fill(linearOf(level)), [0.5, 0.5, 0.5], 1, [n, 3], n + 1)
    value.forEach((v, c) =>
      assert.equal(fromHalf(toHalf(v)), v, `level ${level}, channel ${c}: ${v} is no half float`),
    )
  }
})

test('the 16-bit program keeps the shading history and the resurrected frame’s in 32 bits — read, blended and rounded — and measures them and the input in 32 bits, each rounded once', () => {
  for (const format of FORMATS) {
    const text = wgslSource(rejectShadingShader(format, true))
    assert.match(text, /fn keptGuide\(input:vec3f,history:vec3f,taken:f32,g:vec2i\)->vec3f\{/)
    assert.match(text, /var guide:array<vec4f,\d>;/)
    assert.match(text, /guide\[r\]=guideAt\(back\[r\]\);/)
    assert.match(
      text,
      /textureStore\(guideOut,g,vec4f\(keptGuide\(vec3f\(input\[r\]\)\*scale,guide\[r\]\.rgb,f32\(taken\),g\),edge\)\);/,
    )
    assert.match(text, /exposedInput\[r\]=vec3h\(linearToMeasure\(vec3f\(input\[r\]\)\*scale\)\);/)
    assert.match(text, /exposedHistory\[r\]=vec3h\(guide\[r\]\.rgb\*guide\[r\]\.rgb\);/)
    // The frame a texel may be resurrected from, which it then keeps as its history.
    assert.match(text, /var other:array<vec4f,\d>;/)
    assert.match(text, /other\[r\]=resurrectedGuideAt\(pixel\[r\],closest\[r\]\);/)
    assert.match(text, /let past=vec3h\(other\[r\]\.rgb\*other\[r\]\.rgb\);/)
    assert.match(text, /exposedOther\[r\]=vec3h\(other\[r\]\.rgb\*other\[r\]\.rgb\);/)
    assert.match(text, /if\(resurrect\[r\]\)\{guide\[r\]=other\[r\];\}/)
  }
})

test('the history’s error the rejection widens by is its store’s step in the measurement space, and in 16 bits the program’s own rounding besides', () => {
  for (const format of FORMATS)
    for (const half of [false, true]) {
      const { guideError } = shaderRun<{ guideError: (m: number[]) => number[] }>(
        rejectShadingShader(format, half),
        ['guideError'],
        // The 16-bit vectors are computed in double precision here: the arithmetic is what is compared.
        { vec3h: builtins.vec3f },
      )
      const m = [0.0025, 0.25, 0.81]
      const expected = m.map((v) => guideErrorOf(format, v, half))
      // To the nine digits the shader's literals are written with: a share of each value.
      const error = guideError(m)
      for (const [at, value] of expected.entries())
        near(error[at], value, `${format}${half ? ' in 16 bits' : ''} at ${m[at]}`, 1e-8 * value)
    }
})
