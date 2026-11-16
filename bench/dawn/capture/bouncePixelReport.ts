// What a road pixel's bounce light says at an image (`bouncePixel.ts`, #1598): the words the two reads leave
// (`BOUNCE_AT`), decoded — the four probes the integration reads, uniform or adaptive, with their weights,
// their share of moving rays and their light toward the pixel's normal; the weights' sums the hand-over
// reads; the fresh light with its moving share and its estimate mark; the frames word this image and the
// last (`spFramesOf`: the images the surface was seen, the moving share, the occlusion's own count, set
// aside), the occlusion's count from one to the other (`occlusionVerdict`); the memory of each probe's
// directions (`directionWord`: the images each holds, the marks of a mover); and the occlusion.
import { fromHalf } from '../../../packages/math/src/float/half.ts'
import { clamp } from '../../../packages/math/src/scalar/reals.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import { length3 } from '../../../packages/math/src/vector/vector.ts'
import { unpackLightWord } from '../../../packages/sdk-browser/src/gpu/core/smallFloat.ts'
import { f32 } from './vanProbesReport.ts'

/** The most texels a probe's octahedron holds a side (`gather`), whose direction words the history read leaves. */
export const BOUNCE_SIDE = 16

/** Where each read leaves its words: the pick's (`bouncePick`, to `shadingNow` less one) and the history's (`bounceHistory`). */
export const BOUNCE_AT = {
  pixel: 0,
  kind: 1,
  depth: 2,
  plane: 3,
  gentler: 4,
  places: 5,
  weights: 9,
  moving: 13,
  light: 17,
  bits: 21,
  inverse: 22,
  most: 23,
  longest: 24,
  uniform: 25,
  gridX: 26,
  tile: 27,
  shadingNow: 28,
  shadingLast: 29,
  fresh: 32,
  kept: 36,
  side: 37,
  occlusion: 54,
  occlusionNow: 55,
  occlusionOwn: 56,
  bent: 57,
  directions: 64,
} as const
export const BOUNCE_WORDS = BOUNCE_AT.directions + 4 * BOUNCE_SIDE * BOUNCE_SIDE

/** The codes of a frames field (`SCREEN_PROBE_CONSTANTS.maxFramesCoded`) and the set-aside bit (`historyWgsl.ts`). */
const FRAME_CODES = 15
const ASIDE = 1 << 20

/** A frames code's images (`spFramesOfCode`): its share of the longest history up to fifteen, the longest at fifteen. */
const framesOfCode = (code: number, longest: number) =>
  code === FRAME_CODES ? longest : (code / FRAME_CODES) * Math.min(longest, FRAME_CODES)
/** The code of `frames` images (`spFramesCode`). */
const codeOf = (frames: number, longest: number) =>
  Math.round(clamp(frames / Math.min(longest, FRAME_CODES), 0, 1) * FRAME_CODES)

export type FramesWord = ReturnType<typeof framesWord>

/** The frames word of the shading texture (its second word, `spFramesOf` with the hood), under a history of `longest` images. */
export function framesWord(word: number, longest: number) {
  return {
    code: word & 15,
    frames: framesOfCode(word & 15, longest),
    amount: ((word >>> 4) & 15) / 15,
    occlusionCode: (word >>> 8) & 15,
    occlusion: framesOfCode((word >>> 8) & 15, longest),
    aside: (word & ASIDE) !== 0,
    none: word === 0,
  }
}

/** The last code of a direction's images (`SP_WORD_CODES`, `probeFilterWgsl.ts`): the longest history. */
const WORD_CODES = 15

/** A direction's history word (`spHistoryWord`, the alpha of the probes' history radiance), under a history of `longest` images:
 *  its hit's code, the images it holds (four bits: each image up to fourteen, the last code the longest, `spWordImages`), whether a
 *  mover's ray made it (`spWordMover`). */
export function directionWord(alpha: number, longest: number) {
  const word = Math.abs(alpha) >>> 0
  const code = word & 15
  return {
    hit: word >>> 4,
    images: code === WORD_CODES ? longest : code,
    mover: alpha < 0,
  }
}

/** The share of a light whose share `moving` moves, as it cuts the histories beside the light (`spFastAmount`): `inverse` its
 *  inverse fraction, `most` its most. */
export function fastAmount(moving: number, inverse: number, most: number) {
  const share = clamp(moving * inverse, 0, 1)
  return clamp(Math.min((share - 0.2) / 0.8, most), 0, 1)
}

const n = (v: number, digits = 3) => v.toFixed(digits)

/** What became of the occlusion's own count from the last image's word `last` to this one's `now`: kept whole (one image more), or
 *  cut, by how many codes. */
export function occlusionVerdict(now: FramesWord, last: FramesWord, longest: number) {
  if (now.none) return 'nothing kept: no history this image'
  if (last.none)
    return 'the last image kept nothing at this pixel: a disocclusion, or its history stood elsewhere'
  const free = Math.min(last.occlusion + 1, longest)
  const expected = codeOf(free, longest)
  if (now.occlusionCode >= expected - 1) return `the occlusion's count kept whole (${n(free, 1)})`
  return (
    `the occlusion's count CUT by ${expected - now.occlusionCode} codes (${n(free, 1)} → ${n(now.occlusion, 1)}): ` +
    'the clamp moved its history, or the light that moves cut it where no clamp holds it'
  )
}

const luminance = ([r, g, b]: readonly number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
const said = (w: FramesWord) =>
  `seen ${n(w.frames, 1)} (moving ${n(w.amount, 2)}, occlusion ${n(w.occlusion, 1)}${w.aside ? ', set aside' : ''})`

/** What the reads read. */
export type BounceRead = {
  words: Uint32Array
  error: string | null
  pixel: readonly number[]
  cell: readonly number[]
  canvas: readonly number[]
}

/** The amount of an occlusion word with its bent normal (`spBentUnpack`: the length of its 11-11-10 vector). */
export const bentAmount = (word: number) =>
  length3(
    ((word >>> 21) / 2047) * 2 - 1,
    (((word >>> 10) & 2047) / 2047) * 2 - 1,
    ((word & 1023) / 1023) * 2 - 1,
  )

/** The line of the pixel's occlusion: this image's search at its texel, the history's own and what the lighting reads (the young
 *  history's filtered word where the pixel is set aside), its count and its neighbourhood (`spDeviationOf`, `spHoodMeanOf`). */
function occlusionLine(read: BounceRead, now: FramesWord, code: number) {
  const A = BOUNCE_AT
  const at = (k: number) => read.words[k]!
  const bent = at(A.bent) === 1
  const amount = bent ? bentAmount(at(A.occlusion)) : f32(at(A.occlusion))
  const own = bentAmount(now.aside ? at(A.occlusionOwn) : at(A.occlusionNow))
  return (
    `occlusion: searched ${n(amount)}; ` +
    `the history's own ${n(own)}, the lighting reads ${n(bentAmount(at(A.occlusionNow)))}${now.aside ? ' (set aside)' : ''}; ` +
    `its count ${n(now.occlusion, 1)}, its neighbourhood ${n(((code >>> 21) & 255) / 255)} ± ${n(((code >>> 12) & 255) / 255)}`
  )
}

/** The memory of the directions of the probe at slot `k` of the read: the texels that hold an image, their images (mean, fewest,
 *  most), those a mover's ray made. */
function directionsLine(words: Uint32Array, k: number, longest: number) {
  const A = BOUNCE_AT
  const side = Math.min(words[A.side]!, BOUNCE_SIDE)
  const texels = Array.from({ length: side * side }, (_, t) =>
    directionWord(f32(words[A.directions + k * BOUNCE_SIDE * BOUNCE_SIDE + t]!), longest),
  )
  const held = texels.filter((t) => t.images > 0)
  const images = held.map((t) => t.images)
  const mean = images.reduce((a, b) => a + b, 0) / Math.max(held.length, 1)
  const range = held.length ? `${n(minOf(images), 1)} to ${n(maxOf(images), 1)}` : '-'
  const marked = texels.filter((t) => t.mover).length
  return `its directions: ${held.length} of ${texels.length} hold a history, ${n(mean, 1)} images (${range}), ${marked} a mover's`
}

/** The lines of one image's read at display pixel `display`. */
export function bounceLines(head: string, display: readonly number[], read: BounceRead) {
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
  const bits = at(A.bits)
  const plane = float(A.plane)
  lines.push(
    say(
      `pick: tile ${at(A.tile)}; the uniform corners weigh ${n(plane)} by the plane` +
        `${plane < 0.02 ? ' (under twice the minimum: handed over)' : ''}, ${n(float(A.gentler))} by the gentler plane; ` +
        `valid ${bits & 1}, estimated ${(bits >> 1) & 1}`,
    ),
  )
  for (let k = 0; k < 4; k++) {
    const place = at(A.places + k)
    const [x, y] = [place & 0xffff, place >>> 16]
    const adaptive = y * at(A.gridX) + x >= at(A.uniform)
    lines.push(
      say(
        `probe ${k + 1} ${adaptive ? 'adaptive' : 'uniform'} (${x}, ${y}): weight ${n(float(A.weights + k))}, ` +
          `moving share ${n(float(A.moving + k))}, light toward the normal ${n(float(A.light + k))}; ` +
          directionsLine(read.words, k, longest),
      ),
    )
  }
  const [a, mark] = [fromHalf(at(A.fresh + 1) & 0xffff), fromHalf(at(A.fresh + 1) >>> 16)]
  lines.push(
    say(
      `fresh: luminance ${n(luminance(unpackLightWord(at(A.fresh))))}${mark < 0 ? ' (an estimate)' : ''}, ` +
        `moving share ${n(a)} (it cuts the occlusion where no clamp holds it by ${n(fastAmount(Math.abs(a), inverse, most), 2)}); ` +
        `the light kept ${n(luminance(unpackLightWord(at(A.kept))))}`,
    ),
  )
  const now = framesWord(at(A.shadingNow), longest)
  const last = framesWord(at(A.shadingLast), longest)
  lines.push(
    say(
      `frames (the last image's word at this pixel, not where it stood): last ${said(last)} → now ${said(now)} of ${longest}: ` +
        occlusionVerdict(now, last, longest),
    ),
  )
  lines.push(say(occlusionLine(read, now, at(A.shadingNow))))
  return lines
}
