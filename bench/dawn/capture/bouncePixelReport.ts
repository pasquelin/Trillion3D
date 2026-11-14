// What a road pixel's bounce light says at an image (`bouncePixel.ts`, #1598): the words the two reads leave
// (`BOUNCE_AT`), decoded — the integration's pick, the fresh light with its moving share and noise, the
// light's short memory, the frames word this image and the last (`spFramesOf`: frames, the fast update's
// amount, the occlusion's frames, the hold, set aside), the moving probes' own history of the four
// probes and the occlusion (`occlusionLine`) —, and which gate cut the history and by how much
// (`historyVerdict`).
import { fromHalf } from '../../../packages/math/src/float/half.ts'
import { clamp, clampLowWins } from '../../../packages/math/src/scalar/reals.ts'
import { length3 } from '../../../packages/math/src/vector/vector.ts'
import { unpackLightWord } from '../../../packages/sdk-browser/src/gpu/core/smallFloat.ts'
import { f32 } from './vanProbesReport.ts'

/** Where each read leaves its words: the pick's (`bouncePick`, to `history`'s first less one) and the history's (`bounceHistory`). */
export const BOUNCE_AT = {
  pixel: 0,
  kind: 1,
  depth: 2,
  offset: 3,
  places: 5,
  weights: 9,
  moving: 13,
  luminance: 17,
  bits: 21,
  inverse: 22,
  most: 23,
  longest: 24,
  flags: 25,
  near: 26,
  tile: 27,
  shadingNow: 28,
  shadingLast: 29,
  shortNow: 30,
  shortLast: 31,
  fresh: 32,
  kept: 36,
  history: 37,
  texels: 53,
  occlusion: 54,
  occlusionNow: 58,
  occlusionOwn: 59,
  bent: 60,
} as const
export const BOUNCE_WORDS = 64

/** The codes of a frames field (`SCREEN_PROBE_CONSTANTS.maxFramesCoded`), the set-aside bit and the hold's shift (`historyWgsl.ts`). */
const FRAME_CODES = 15
const ASIDE = 1 << 20
const HOLD_SHIFT = 29

/** A frames code's images (`spFramesOfCode`): its share of the longest history up to fifteen, the longest at fifteen. */
const framesOfCode = (code: number, longest: number) =>
  code === FRAME_CODES ? longest : (code / FRAME_CODES) * Math.min(longest, FRAME_CODES)
/** The code of `frames` images (`spFramesCode`). */
const codeOf = (frames: number, longest: number) =>
  Math.round(clamp(frames / Math.min(longest, FRAME_CODES), 0, 1) * FRAME_CODES)

export type FramesWord = ReturnType<typeof framesWord>

/** The frames word of the shading texture (its second word, `spFramesOf` with the hood and the hold), under a history of `longest` images. */
export function framesWord(word: number, longest: number) {
  return {
    code: word & 15,
    frames: framesOfCode(word & 15, longest),
    amount: ((word >>> 4) & 15) / 15,
    occlusion: framesOfCode((word >>> 8) & 15, longest),
    aside: (word & ASIDE) !== 0,
    hold: word >>> HOLD_SHIFT,
    none: word === 0,
  }
}

/** The fast update's amount for a light whose share `moving` moves (`spFastAmount`): `inverse` its inverse fraction, `most` its most. */
export function fastAmount(moving: number, inverse: number, most: number) {
  const share = clamp(moving * inverse, 0, 1)
  return clamp(Math.min((share - 0.2) / 0.8, most), 0, 1)
}

const n = (v: number, digits = 3) => v.toFixed(digits)

/** Which gate cut the history of a pixel whose word was `last` and is `now`: the images it would keep (`free`, one more), the fast
 *  update's cap (one less its amount, this image's or the last's held, of the longest), and what it kept against them. */
export function historyVerdict(now: FramesWord, last: FramesWord, longest: number, most: number) {
  if (now.none) return 'nothing kept: no history this image'
  if (last.none)
    return 'the last image kept nothing at this pixel: a disocclusion, or its history stood elsewhere'
  const free = Math.min(last.frames + 1, longest)
  const fast = clampLowWins(last.amount, now.amount, most)
  const cap = (1 - fast) * longest
  const expected = codeOf(Math.min(free, cap), longest)
  const numbers = `free ${n(free, 1)}, the fast update's cap ${n(cap, 1)} (amount ${n(fast, 2)})`
  if (now.code > expected + 1)
    return `${numbers}: THE PRE-BLUR held — the fast update's cut gave way to its box`
  if (now.code >= expected - 1)
    return `${numbers}: ${cap < free ? 'THE FAST UPDATE cut it' : 'kept whole'}`
  return `${numbers}: CUT PAST THE FAST UPDATE by ${expected - now.code} codes — the pre-blur's box, the light's change or the hold`
}

const luminance = ([r, g, b]: readonly number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
const halves = (word: number) => [fromHalf(word & 0xffff), fromHalf(word >>> 16)] as const
const said = (w: FramesWord) =>
  `${n(w.frames, 1)} (amount ${n(w.amount, 2)}, occlusion ${n(w.occlusion, 1)}, hold ${w.hold}${w.aside ? ', set aside' : ''})`

/** What the reads read; `image` the size of the image the probes ran at. */
export type BounceRead = {
  words: Uint32Array
  error: string | null
  pixel: readonly number[]
  cell: readonly number[]
  canvas: readonly number[]
  image: readonly number[]
}

/** The amount of an occlusion word with its bent normal (`spBentUnpack`: the length of its 11-11-10 vector). */
export const bentAmount = (word: number) =>
  length3(
    ((word >>> 21) / 2047) * 2 - 1,
    (((word >>> 10) & 2047) / 2047) * 2 - 1,
    ((word & 1023) / 1023) * 2 - 1,
  )

/** The occluders' motion beside an occlusion (`spOccludersWord`, or the half floats beside the amount), in the pixels of an image
 *  `image` (device coordinates, `y` up, to pixels, `y` down): none where no occluder shut any sky. */
export function occludersMotion(words: readonly number[], bent: boolean, image: readonly number[]) {
  const [x, y, held] = bent
    ? words[1] === 0
      ? [0, 0, 0]
      : [...halves(words[1]!), 1]
    : [f32(words[1]!), f32(words[2]!), f32(words[3]!)]
  if (held! <= 0.5) return null
  return [(x! * image[0]!) / 2, (-y! * image[1]!) / 2] as const
}

/** The line of the pixel's occlusion: this image's search at its texel with its occluders' motion, the history's own and what the lighting
 *  reads (the young history's filtered word where the pixel is set aside), its count and its neighbourhood (`spDeviationOf`, `spHoodMeanOf`). */
function occlusionLine(read: BounceRead, now: FramesWord, code: number) {
  const A = BOUNCE_AT
  const at = (k: number) => read.words[k]!
  const bent = at(A.bent) === 1
  const searched = [0, 1, 2, 3].map((k) => at(A.occlusion + k))
  const amount = bent ? bentAmount(searched[0]!) : f32(searched[0]!)
  const moved = occludersMotion(searched, bent, read.image)
  const own = bentAmount(now.aside ? at(A.occlusionOwn) : at(A.occlusionNow))
  return (
    `occlusion: searched ${n(amount)} (its occluders ${moved ? `moved (${n(moved[0], 2)}, ${n(moved[1], 2)}) px` : 'still, or none'}); ` +
    `the history's own ${n(own)}, the lighting reads ${n(bentAmount(at(A.occlusionNow)))}${now.aside ? ' (set aside)' : ''}; ` +
    `its count ${n(now.occlusion, 1)}, its neighbourhood ${n(((code >>> 21) & 255) / 255)} ± ${n(((code >>> 12) & 255) / 255)}`
  )
}

/** The lines of one image's read at display pixel `display`, `stochastic` the mode flag of the stochastic interpolation. */
export function bounceLines(
  head: string,
  display: readonly number[],
  read: BounceRead,
  stochastic: number,
) {
  const A = BOUNCE_AT
  const at = (k: number) => read.words[k]!
  const float = (k: number) => f32(at(k))
  const say = (what: string) => `[bench] bounce-pixel   ${what}`
  const [longest, inverse, most] = [at(A.longest), float(A.inverse), float(A.most)]
  const kind = at(A.kind)
  const lines = [
    `${head}: display (${display.join(', ')}) of ${read.canvas.join('×')} → pixel (${read.pixel.join(', ')}), cell (${read.cell.join(', ')}); ` +
      `${kind & 1 ? 'lit' : 'unlit'}${kind & 2 ? ' foliage' : ''}, depth ${n(float(A.depth), 2)}`,
  ]
  if (read.error) lines.push(say(`the read's error: ${read.error}`))
  const near = float(A.near)
  const nearFast = near >= 0 ? fastAmount(near, inverse, most) : 0
  const bits = at(A.bits)
  const draws = (at(A.flags) & stochastic) !== 0 && (bits & 4) === 0
  const kept =
    near >= 0 ? `, jitter kept ${n(100 * (1 - nearFast / Math.max(most, 1e-6)), 0)} %` : ''
  lines.push(
    say(
      `pick: jitter (${n(float(A.offset), 1)}, ${n(float(A.offset + 1), 1)}) px, tile ${at(A.tile)}; ` +
        (near >= 0
          ? `the four uniform probes' most moving share ${n(near)} (fast update there ${n(nearFast, 2)}${kept})`
          : 'no near share on this head') +
        `; ${draws ? 'draws one probe' : 'reads the four'}; valid ${bits & 1}, estimated ${(bits >> 1) & 1}`,
    ),
  )
  const texels = Math.max(at(A.texels), 1)
  for (let k = 0; k < 4; k++) {
    const place = at(A.places + k)
    const [past, sum, least, longestHeld] = [0, 1, 2, 3].map((i) => at(A.history + 4 * k + i))
    lines.push(
      say(
        `probe ${k + 1} (${place & 0xffff}, ${place >>> 16}): weight ${n(float(A.weights + k))}, moving share ${n(float(A.moving + k))}, ` +
          `luminance ${n(float(A.luminance + k))}; its texels' own history ${n(sum! / texels, 1)} images (${least} to ${longestHeld}), ` +
          `${n((100 * past!) / texels, 0)} % past one`,
      ),
    )
  }
  const [a, noise] = halves(at(A.fresh + 1))
  const fresh = luminance(unpackLightWord(at(A.fresh)))
  lines.push(
    say(
      `fresh: luminance ${n(fresh)}, moving share a ${n(a)} (its fast update ${n(fastAmount(Math.abs(a), inverse, most), 2)}), ` +
        `noise ${n(noise)}; the light kept ${n(luminance(unpackLightWord(at(A.kept))))}`,
    ),
  )
  const [memory, memoryNoise] = halves(at(A.shortLast))
  const change = Math.abs(fresh - memory) / Math.max(fresh, memory, 1e-6)
  const span = 3 * Math.max(noise, memoryNoise, 0.125)
  lines.push(
    say(
      `short memory: the last image's fresh luminance here ${n(memory)} (noise ${n(memoryNoise)}): the fresh light moved ` +
        `${n(100 * change, 0)} % against a span of ${n(100 * span, 0)} % (the change cuts past twice the span)`,
    ),
  )
  const now = framesWord(at(A.shadingNow), longest)
  const last = framesWord(at(A.shadingLast), longest)
  lines.push(
    say(
      `frames (the last image's word at this pixel, not where it stood): last ${said(last)} → now ${said(now)} of ${longest}: ` +
        historyVerdict(now, last, longest, most),
    ),
  )
  lines.push(say(occlusionLine(read, now, at(A.shadingNow))))
  return lines
}
