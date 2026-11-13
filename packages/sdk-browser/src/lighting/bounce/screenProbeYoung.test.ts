// The screen probes' young history's filter (`youngWgsl.ts`, run in JavaScript by `shaderRun`) on a field of pixels the test writes, and the
// temporal pass's part of it: the words the lighting reads, the footprint's law, its stops, the material's occlusion kept apart, the bit that
// sets a pixel's words aside and the one predicate every pass reads of it, the copies over the history and back, a settled pixel that pays
// nothing, and the tiles listed once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { packLight, unpackLight } from '../../gpu/core/smallFloatWgsl.ts'
import { resetYoungTiles } from './screen/encode.ts'
import { SP_ASIDE, SP_BENT_WGSL, spHistory } from './screen/historyWgsl.ts'
import { youngCopyShader, youngShader } from './screen/youngWgsl.ts'
import * as law from '../../../../math/src/wgsl/youngHistory.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'
import { IMAGE_READS } from './screen/imageReads.fixture.ts'
import { screenProbeFlags } from './screen/modeFlags.ts'
import { SCREEN_PROBE_FLAGS as F } from './screen/screenProbeLayout.ts'
import { screenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { DIAGNOSTICS } from '../../../../sdk-core/src/diagnostic/views.ts'
import {
  BOUNCE_LIGHT_VIEW,
  keepsBeautyChain,
  lightViewCode,
  showsRaw,
  taaViewCode,
} from '../../visibility/shader/shadeMode.ts'

/** A pixel of the field: its light, its occlusion's amount (the open sky straight up), its counts (the light's, the occlusion's), the
 *  deviation of its occlusion's neighbourhood, its depth (its point stands at that height), its normal and kind; `none` for a pixel that
 *  holds nothing; `aside` whether its words are set aside, as the temporal pass sets them unless named (a count under eight frames). */
type Pixel = {
  light: number
  occlusion: number
  frames: number
  occlusionFrames?: number
  deviation?: number
  z?: number
  N?: number[]
  foliage?: boolean
  rough?: number
  none?: boolean
  aside?: boolean
  sky?: number[]
}

const words = shaderRun<{
  packLight: (c: number[]) => number
  unpackLight: (word: number) => number[]
  spBentPack: (v: number[]) => number
  spBentUnpack: (word: number) => number[]
  spShadingPack: (N: number[], foliage: boolean) => number
  spFramesOf: (frames: number, fast: number, occlusion: number) => number
  spDeviationOf: (deviation: number) => number
  spFramesHeld: (code: number) => number
  spFastHeld: (code: number) => number
  spOcclusionFramesHeld: (code: number) => number
  spDeviationHeld: (code: number) => number
  spAside: (code: number) => boolean
}>(
  wgslModule(packLight, unpackLight, SP_BENT_WGSL, spHistory(9, 10, 8)),
  [
    'packLight',
    'unpackLight',
    'spBentPack',
    'spBentUnpack',
    'spShadingPack',
    'spFramesOf',
    'spDeviationOf',
    'spFramesHeld',
    'spFastHeld',
    'spOcclusionFramesHeld',
    'spDeviationHeld',
    'spAside',
  ],
  { sp: { counts: [LONGEST, 0, 0, 0] } },
)

/** Whether the temporal pass sets the words of a pixel of `frames` and `occlusionFrames` aside: one of them under eight frames. */
const asideOf = (frames: number, occlusionFrames: number) => Math.min(frames, occlusionFrames) < 8

/** The words and shading the temporal pass writes of `p`. */
const written = (p: Pixel) => ({
  word: p.none
    ? [0, 0, 0, 0]
    : [
        words.packLight([p.light, p.light, p.light]),
        words.packLight([p.rough ?? 0, p.rough ?? 0, p.rough ?? 0]),
        words.packLight([p.light, p.light, p.light]),
        words.spBentPack((p.sky ?? [0, 1, 0]).map((c) => c * p.occlusion)),
      ],
  shading: [
    words.spShadingPack(p.N ?? [0, 1, 0], p.foliage ?? false),
    (words.spFramesOf(p.frames, 0, p.occlusionFrames ?? p.frames) |
      words.spDeviationOf(p.deviation ?? 0) |
      ((p.aside ?? asideOf(p.frames, p.occlusionFrames ?? p.frames)) ? SP_ASIDE : 0)) >>>
      0,
  ],
  z: p.z ?? 0,
})

/** The pixel the tests filter: the fifth of the tile (2, 2) of a 64 by 64 image. */
const AT = [20, 20]

/** A texture of a run: what it holds at a texel — `base` of the texel where nothing was stored there — and the texels stored. */
function texture(base: (t: number[]) => number[] = () => [0, 0, 0, 0]) {
  const texels = new Map<string, number[]>()
  const key = (t: number[]) => `${t[0]},${t[1]}`
  return {
    texels,
    load: (t: number[]) => texels.get(key(t)) ?? base(t),
    store: (t: number[], value: number[]) => void texels.set(key(t), value),
    at: (t: number[]) => texels.get(key(t)),
  }
}
type Texture = ReturnType<typeof texture>

/** The loads and stores of a run, on the textures it names. */
const texels = {
  textureLoad: (texture: Texture, t: number[]) => texture.load(t),
  textureStore: (texture: Texture, t: number[], value: number[]) => texture.store(t, value),
}

/** What the temporal pass wrote of a field whose pixel `AT` is `own` and every other `other` (or `other` of the texel): the history of this
 *  turn, the shading and the depths. */
function fieldOf(own: Pixel, other: Pixel | ((t: number[]) => Pixel)) {
  const at = (t: number[]) =>
    written(t[0] === AT[0] && t[1] === AT[1] ? own : typeof other === 'function' ? other(t) : other)
  return {
    words: texture((t) => at(t).word),
    shading: texture((t) => [...at(t).shading, 0, 0]),
    depth: texture((t) => [at(t).z, 0, 0, 0]),
  }
}

/** The young history's filter over the tile (2, 2) of `field`, listed and marked — its first pixel, which clears the mark, and `AT`, or
 *  every pixel of it where `whole` —, the material's occlusion `material` of a texel (none unless named), the parameters' flags `flags`
 *  and the lighting's exposure `exposure`: the filtered words it writes (`filtered`), the history's words it sets aside (`aside`, the
 *  history's other turn) and the young tiles' marks it leaves. */
function filterOf(
  field: ReturnType<typeof fieldOf>,
  {
    material,
    filtered = texture(),
    aside = texture(),
    whole = false,
    flags = 0,
    exposure = 1,
    preExposure = 1,
    bentNormal = true,
    tile = 16,
    tap,
  }: {
    material?: (t: number[]) => number[]
    filtered?: Texture
    aside?: Texture
    whole?: boolean
    flags?: number
    exposure?: number
    preExposure?: number
    bentNormal?: boolean
    tile?: number
    tap?: (k: number, taps: number) => number[]
  } = {},
) {
  const youngMarks = new Array<number>(64).fill(0)
  youngMarks[2 * 8 + 2] = 1
  const { youngFilter } = shaderRun<{
    youngFilter: (wg: number[], groups: number[], local: number[]) => void
  }>(youngShader(bentNormal), ['youngFilter'], {
    sp: { size: [64, 64, tile, 0], counts: [LONGEST, 0, 0, 0], mode: [0, 0, flags, 0], frames: [0, 0, 0, 0], foliage: [0.7, 1, 0, 1] },
    view: { preExposure: [preExposure, 0, 0, 0], lightParams: [0, 0, 0, exposure] },
    youngTiles: { x: 1, y: 1, one: 1, count: 1, entries: [2 | (2 << 16)] },
    youngMarks,
    wordsIn: field.words,
    shadingIn: field.shading,
    depthIn: field.depth,
    filteredOut: filtered,
    asideOut: aside,
    // The point a pixel shows stands at the height of its depth: the field is the plane y = 0 but where a pixel's depth lifts it.
    worldAt: (p: number[], z: number) => [p[0] * 0.01, z, p[1] * 0.01],
    spDepthOf: () => 10,
    ...(material && { spMaterialOf: material }),
    blueNoiseScalar: () => 0.5,
    blueNoiseVec2: () => [0, 0],
    // The disc's taps on a ring at 0.9 of the radius, unless the test places them.
    reflectionReuseTap:
      tap ??
      ((k: number, taps: number) => [
        0.9 * Math.cos((2 * Math.PI * k) / taps),
        0.9 * Math.sin((2 * Math.PI * k) / taps),
      ]),
    ...texels,
  })
  const locals = whole
    ? Array.from({ length: 64 }, (_, k) => [k % 8, Math.floor(k / 8), 0])
    : [
        [0, 0, 0],
        [AT[0] - 16, AT[1] - 16, 0],
      ]
  for (const local of locals) youngFilter([0, 0, 0], [1, 1, 1], local)
  return { filtered, aside, youngMarks }
}

/** The young history's filter run over a field whose pixel `AT` is `own` and every other `other` (or `other` of the texel), the material's
 *  occlusion `material` of a texel (none unless named): the words it stores at the pixel (`stored`, none where it leaves the temporal pass's),
 *  the history's words it sets aside there, and the young tiles' marks it leaves. */
function filterField(
  own: Pixel,
  other: Pixel | ((t: number[]) => Pixel),
  material?: (t: number[]) => number[],
  options: Parameters<typeof filterOf>[1] = {},
) {
  const { filtered, aside, youngMarks } = filterOf(fieldOf(own, other), { material, ...options })
  const stored = filtered.at(AT)
  return {
    stored,
    setAside: aside.at(AT),
    youngMarks,
    light: stored && words.unpackLight(stored[0])[0],
    occlusion: stored && words.spBentUnpack(stored[3])[3],
    rough: stored && words.unpackLight(stored[1])[0],
    sky: stored && words.spBentUnpack(stored[3]),
  }
}

/** The copy of the words set aside (`youngCopy`) of `source` into `target` where `shading` says, over the listed tiles `tiles` of textures
 *  of `size`: every workgroup the list's dispatch runs, and one past its count. */
function copyOver(shading: Texture, source: Texture, target: Texture, tiles: number[][], size = [64, 64]) {
  const { youngCopy } = shaderRun<{
    youngCopy: (wg: number[], groups: number[], local: number[]) => void
  }>(youngCopyShader(), ['youngCopy'], {
    sp: { size: [64, 64, 16, 0], counts: [LONGEST, 0, 0, 0] },
    youngTiles: { x: tiles.length, y: 1, one: 1, count: tiles.length, entries: tiles.map(([x, y]) => x | (y << 16)) },
    shadingIn: shading,
    copyIn: source,
    copyOut: target,
    textureDimensions: () => size,
    ...texels,
  })
  for (let wg = 0; wg <= tiles.length; wg++)
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) youngCopy([wg, 0, 0], [tiles.length + 1, 1, 1], [x, y, 0])
}

const near = (a: number | undefined, b: number, what: string, within = 3e-3) =>
  assert.ok(a !== undefined && Math.abs(a - b) <= within, `${what}: ${a} against ${b}`)

/** The mean of lights by their weights, tonemapped by `heavy` (how young, times the exposure) and back, as the filter takes it. */
const blend = (samples: [number, number][], heavy: number) => {
  const m =
    samples.reduce((sum, [c, w]) => sum + (w * c) / (1 + heavy * c), 0) /
    samples.reduce((sum, [, w]) => sum + w, 0)
  return m / (1 - heavy * m)
}

/** Sixteen neighbours on the pixel's plane, each of `n` frames, weigh one each: the tonemapped mean of the pixel's light and theirs. */
const mean = (own: number, theirs: number, ownWeight: number, taps: number) => {
  const t = (c: number) => c / (1 + c)
  const m = (ownWeight * t(own) + taps * t(theirs)) / (ownWeight + taps)
  return m / (1 - m)
}

test('a pixel with no frame amid sixteen neighbours on its plane shows their light and occlusion, not its own noise', () => {
  const seen = filterField({ light: 1, occlusion: 0.9, frames: 0 }, { light: 0.5, occlusion: 0.5, frames: 0 })
  near(seen.occlusion, (0.9 + 16 * 0.5) / 17, 'occlusion: its one sample among sixteen')
  assert.ok(Math.abs(seen.occlusion! - 0.5) <= 0.05, `0.5 within 0.05: ${seen.occlusion}`)
  near(seen.light, mean(1, 0.5, 1, 16), 'light, tonemapped', 0.02)
  assert.deepEqual(seen.setAside, written({ light: 1, occlusion: 0.9, frames: 0 }).word, 'its history’s words set aside as written')
  assert.equal(seen.youngMarks[2 * 8 + 2], 0, 'the tile’s mark is cleared for the next image')
})

test('a neighbour off the pixel’s plane, of another kind or facing away gives nothing: the pixel at a depth step keeps its own', () => {
  const own = { light: 1, occlusion: 0.9, frames: 0 }
  const others: [string, Pixel][] = [
    ['a depth step', { light: 0.5, occlusion: 0.5, frames: 0, z: 1 }],
    ['another kind', { light: 0.5, occlusion: 0.5, frames: 0, foliage: true }],
    ['a normal at a right angle', { light: 0.5, occlusion: 0.5, frames: 0, N: [1, 0, 0] }],
    ['nothing held', { light: 0.5, occlusion: 0.5, frames: 0, none: true }],
  ]
  for (const [what, other] of others) {
    const seen = filterField(own, other)
    near(seen.occlusion, 0.9, `${what}: occlusion`)
    near(seen.light, 1, `${what}: light`, 0.02)
  }
})

test('a settled pixel pays nothing: the temporal pass stores its three textures alone, sets no word aside and lists no tile, and the filter stores nothing', () => {
  const seen = filterField({ light: 1, occlusion: 0.9, frames: 8, occlusionFrames: 10 }, { light: 0.5, occlusion: 0.5, frames: 0 })
  assert.equal(seen.stored, undefined, 'nothing stored over the temporal pass’s words')
  assert.equal(seen.setAside, undefined, 'nor set aside')
  const settled = temporalPixel({
    fresh: [1, 1, 1, 0.01],
    occlusion: [0, 1, 0, 0.6],
    hood: [[0, 1, 0, 0.6], [0.2, 0.2, 0.2, 0.2]],
    kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.5], counts: [LONGEST, 0, LONGEST] },
  })
  assert.equal(settled.aside, false, 'its words are the history’s, which the lighting reads')
  assert.equal(settled.stores.size, 3, 'the history’s words, the shading and the depth: no store more')
  assert.equal(settled.youngTiles.count, 0, 'and its tile is not listed')
  assert.ok(settled.youngMarks.every((mark) => mark === 0))
})

test('the temporal pass sets a pixel’s words aside where its light’s or its occlusion’s frames are under eight, never where both are settled', () => {
  const pixelOf = (counts: number[]) =>
    temporalPixel({
      fresh: [1, 1, 1, 0.01],
      occlusion: [0, 1, 0, 0.6],
      hood: [[0, 1, 0, 0.6], [0.2, 0.2, 0.2, 0.2]],
      kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.5], counts },
    })
  const pixels = [
    [LONGEST, 0, LONGEST],
    [LONGEST, 0, 2],
    [2, 0, LONGEST],
    [6, 0, 6],
    [7, 0, 9],
  ].map(pixelOf)
  for (const pixel of pixels)
    assert.equal(
      pixel.aside,
      asideOf(pixel.frames, pixel.occlusionFrames),
      `${pixel.frames} and ${pixel.occlusionFrames} frames`,
    )
  assert.deepEqual(
    pixels.map((pixel) => pixel.aside),
    [false, true, true, true, false],
    'settled, the occlusion young, the light young, both young, eight frames and ten',
  )
})

test('an occlusion kept in no history counts as its light does: settled at rest, so a still view sets nothing aside', () => {
  const pixelOf = (flags: number) =>
    temporalPixel(
      {
        fresh: [1, 1, 1, 0.01],
        occlusion: [0, 1, 0, 0.6],
        hood: [[0, 1, 0, 0.6], [0.2, 0.2, 0.2, 0.2]],
        kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.5], counts: [LONGEST, 0, LONGEST] },
      },
      flags,
    )
  const kept = pixelOf(F.temporal | F.occlusion | F.occlusionTemporal | F.youngHistory)
  assert.deepEqual([kept.occlusionFrames, kept.aside], [LONGEST, false], 'kept in time: settled')
  const raw = pixelOf(F.temporal | F.occlusion | F.youngHistory)
  assert.deepEqual(
    [raw.frames, raw.occlusionFrames, raw.aside],
    [LONGEST, LONGEST, false],
    'this image’s alone, counted as the light: nothing set aside at rest',
  )
})

test('the bit is read by `spAside` alone: every count of the word and its deviation read the same with it up', () => {
  const code = (words.spFramesOf(3, 0.5, 6) | words.spDeviationOf(0.2)) >>> 0
  const up = (code | SP_ASIDE) >>> 0
  assert.ok(words.spAside(up) && !words.spAside(code))
  for (const read of ['spFramesHeld', 'spFastHeld', 'spOcclusionFramesHeld', 'spDeviationHeld'] as const)
    assert.equal(words[read](up), words[read](code), read)
})

test('the filter follows the bit, never the counts: a young pixel whose bit is down is left as the temporal pass wrote it, a settled one whose bit is up gives its own words', () => {
  const other = { light: 0.5, occlusion: 0.5, frames: 0 }
  const down = filterField({ light: 1, occlusion: 0.9, frames: 0, aside: false }, other)
  assert.equal(down.stored, undefined, 'no filtered word')
  assert.equal(down.setAside, undefined, 'and nothing set aside')
  const own = { light: 1, occlusion: 0.9, frames: 8, occlusionFrames: 10, aside: true }
  const up = filterField(own, other)
  assert.deepEqual(up.setAside, written(own).word)
  assert.deepEqual(up.stored, written(own).word, 'settled counts: its filtered words are its own, bit for bit')
})

test('the copy lays the words of the pixels set aside alone, over the listed tiles alone, within the texture', () => {
  // Set aside: two pixels of the listed tile (2, 2), one of the tile (3, 2) not listed, two of the listed tile (7, 7) and one past the
  // texture's edge at 62 in it.
  const aside = ['20,20', '23,21', '24,20', '57,57', '61,61', '62,62']
  const shading = texture((t) => [0, aside.includes(`${t[0]},${t[1]}`) ? SP_ASIDE | 3 : 3, 0, 0])
  const source = texture((t) => [t[0], t[1], 7, 9])
  const target = texture()
  copyOver(shading, source, target, [[2, 2], [7, 7]], [62, 62])
  assert.deepEqual([...target.texels.keys()].sort(), ['20,20', '23,21', '57,57', '61,61'])
  for (const [key, value] of target.texels) assert.deepEqual(value, [...key.split(',').map(Number), 7, 9], key)
})

test('the lighting reads the filtered words where the bit is up and the history’s elsewhere; the next image’s temporal pass reads the history as it was written', () => {
  // The pixel set aside amid young neighbours, set aside too, and one settled beside it; the filter run over the whole tile.
  const own = { light: 1, occlusion: 0.9, frames: 0 }
  const settled = { light: 0.25, occlusion: 0.75, frames: 8, occlusionFrames: 10 }
  const beside = [AT[0] + 1, AT[1]]
  const other = (t: number[]) => (t[0] === beside[0] && t[1] === beside[1] ? settled : { light: 0.5, occlusion: 0.5, frames: 0 })
  const field = fieldOf(own, other)
  const before = (t: number[]) => written(t[0] === AT[0] && t[1] === AT[1] ? own : other(t)).word
  // The history's other turn, which this image's temporal pass read: what the last image kept.
  const last = texture(() => [1, 2, 3, 4])
  const youngWords = texture()
  filterOf(field, { filtered: youngWords, aside: last, whole: true })
  copyOver(field.shading, youngWords, field.words, [[2, 2]])
  assert.deepEqual(field.words.load(AT), youngWords.at(AT), 'the filtered words at the pixel set aside')
  assert.notDeepEqual(field.words.load(AT), before(AT))
  assert.deepEqual(field.words.load(beside), before(beside), 'the history’s at the settled pixel')
  // The next image: its turn's texture holds the words set aside, laid back over the history its temporal pass reads.
  copyOver(field.shading, last, field.words, [[2, 2]])
  for (let y = 16; y < 24; y++)
    for (let x = 16; x < 24; x++) assert.deepEqual(field.words.load([x, y]), before([x, y]), `${x}, ${y}`)
})

test('near a moving object the light is filtered and the settled occlusion kept bit for bit', () => {
  const own = { light: 1, occlusion: 0.9, frames: 2, occlusionFrames: LONGEST }
  const seen = filterField(own, { light: 0.5, occlusion: 0.5, frames: 2, occlusionFrames: LONGEST })
  assert.equal(seen.stored![3], written(own).word[3], 'the occlusion word as the temporal pass wrote it')
  // The light of two frames: its own three samples, six neighbours of three samples each kept at (1 − 2/8)², tonemapped by 1 − 2/8.
  const young = 1 - 2 / 8
  const weight = young * young * 3
  const t = (c: number) => c / (1 + young * c)
  const m = (3 * t(1) + 6 * weight * t(0.5)) / (3 + 6 * weight)
  near(seen.light, m / (1 - young * m), 'the light’s own three samples among six neighbours', 0.02)
})

test('a pixel that holds nothing takes its four words from its neighbours, its rough specular too: no hole of light', () => {
  const seen = filterField({ light: 0, occlusion: 0, frames: 0, none: true }, { light: 0.5, occlusion: 0.5, frames: 0, rough: 0.25 })
  near(seen.occlusion, 0.5, 'occlusion')
  near(seen.light, 0.5, 'light', 0.01)
  near(seen.rough, 0.25, 'rough specular', 0.01)
})

test('from its second frame on, an occlusion far from the pixel’s own over its neighbourhood’s deviation weighs nothing', () => {
  const other = { light: 1, occlusion: 0.3, frames: 0 }
  const held = filterField({ light: 1, occlusion: 0.9, frames: 2, deviation: 0.05 }, { ...other, frames: 2 })
  near(held.occlusion, 0.9, 'two frames: 0.6 away is twelve deviations, nothing', 5e-3)
  const young = filterField({ light: 1, occlusion: 0.9, frames: 0, deviation: 0.05 }, other)
  near(young.occlusion, (0.9 + 16 * 0.3) / 17, 'no frame: no stop yet')
})

test('the material’s occlusion is taken out of every sample and the pixel’s own put back: no texture’s detail is shared', () => {
  // Every pixel's true irradiance is one; the neighbours' material leaves a quarter of it, the pixel's a half.
  const material = (t: number[]) => (t[0] === AT[0] && t[1] === AT[1] ? [0.5, 0.5, 0.5] : [0.25, 0.25, 0.25])
  const seen = filterField({ light: 0.5, occlusion: 0.5, frames: 0 }, { light: 0.25, occlusion: 0.5, frames: 0 }, material)
  near(seen.light, 0.5, 'the pixel’s own darkening, its neighbours’ irradiance', 0.01)
})

test('the footprint’s law: the probe tile over √(frames + 1), sixteen taps over frames + 1 from four, a half angle from a radian, faded out at eight frames', () => {
  const { spYoungFootprint } = shaderRun<{
    spYoungFootprint: (frames: number) => { radius: number; taps: number; halfAngle: number; young: number }
  }>(youngShader(true), ['spYoungFootprint'], { sp: { size: [64, 64, 16, 0], counts: [LONGEST, 0, 0, 0] } })
  const law = [0, 1, 3, 7, 8, 10].map((n) => spYoungFootprint(n))
  assert.deepEqual(law.map((f) => f.taps), [16, 8, 4, 4, 4, 4])
  law.forEach((f, i) => near(f.radius, 16 / Math.sqrt([0, 1, 3, 7, 8, 10][i] + 1), `radius ${i}`, 1e-6))
  near(law[0].halfAngle, 1, 'a radian with no frame', 1e-6)
  near(law[5].halfAngle, 0.35, '0.35 for the longest', 1e-6)
  assert.deepEqual(law.map((f) => f.young), [1, 7 / 8, 5 / 8, 1 / 8, 0, 0])
  // A history held to fewer frames than eight is settled at its longest.
  const short = shaderRun<{ spYoungFootprint: (frames: number) => { young: number } }>(
    youngShader(true),
    ['spYoungFootprint'],
    { sp: { size: [64, 64, 16, 0], counts: [4, 0, 0, 0] } },
  )
  assert.equal(short.spYoungFootprint(4).young, 0)
})

test('the temporal pass sets a young pixel’s words aside, stores no more than a settled one, and lists its tile once, the first to mark it', () => {
  const young = temporalPixel({ fresh: [1, 1, 1, 0.5], occlusion: [0, 1, 0, 0.9], hood: [] })
  assert.ok(young.aside)
  assert.equal(young.stores.size, 3, 'the history’s words, the shading and the depth')
  assert.deepEqual(young.youngTiles.entries, [1 | (1 << 16)], 'the tile (1, 1) of the pixel (10, 10)')
  assert.equal(young.youngTiles.count, 1)
  assert.deepEqual([young.youngTiles.x, young.youngTiles.y], [1, 1], 'one workgroup to dispatch')
  assert.equal(young.youngMarks[1 * 8 + 1], 1)
})

test('every closure’s list of young tiles is emptied before the temporal passes', () => {
  const copies: unknown[][] = []
  const encoder = { copyBufferToBuffer: (...args: unknown[]) => void copies.push(args) }
  const [head, first, second] = ['head', 'first', 'second'] as unknown as GPUBuffer[]
  resetYoungTiles(encoder as never, { listHead: head, young: first, closures: { sets: [{ young: second }] } } as never)
  assert.deepEqual(copies, [
    [head, 0, first, 0, 16],
    [head, 0, second, 0, 16],
  ])
})

test('the view of the history’s frames is a raw view of the bounced light alone, listed with the probes, and its image raises the flag', () => {
  const mode = 'screen-probe-history-frames'
  assert.equal(lightViewCode(mode), BOUNCE_LIGHT_VIEW)
  assert.ok(showsRaw(mode) && !keepsBeautyChain(mode))
  assert.equal(taaViewCode(mode), 1, 'the counts stored, not accumulated by the temporal resolve')
  assert.deepEqual([DIAGNOSTICS[mode].group, DIAGNOSTICS[mode].available], ['probes', true])
  const settings = screenProbeSettings()
  assert.equal(screenProbeFlags(settings, { ...IMAGE_READS, historyView: true }) & F.historyView, F.historyView)
  assert.equal(screenProbeFlags(settings, IMAGE_READS) & F.historyView, 0, 'none at any other view')
})

test('while the view of the history’s frames is drawn, the temporal pass sets every lit pixel aside, a settled one too', () => {
  const settled = temporalPixel(
    {
      fresh: [1, 1, 1, 0.01],
      occlusion: [0, 1, 0, 0.6],
      hood: [[0, 1, 0, 0.6], [0.2, 0.2, 0.2, 0.2]],
      kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.5], counts: [LONGEST, 0, LONGEST] },
    },
    F.temporal | F.occlusion | F.occlusionTemporal | F.youngHistory | F.historyView,
  )
  assert.ok(settled.aside)
  assert.equal(settled.youngTiles.count, 1, 'its tile listed')
  assert.equal(settled.frames, LONGEST, 'its counts as they are')
})

test('the view of the history’s frames gives the lighting a pixel’s counts in place of its words, under the exposure, and sets its words aside as written', () => {
  const exposure = 0.25
  const shown = (own: Pixel) => {
    const { filtered, aside } = filterOf(fieldOf(own, { light: 0.5, occlusion: 0.5, frames: 0 }), {
      flags: F.historyView,
      exposure,
    })
    assert.deepEqual(aside.at(AT), written(own).word, 'its history’s words set aside')
    const word = filtered.at(AT)!
    const occlusion = words.spBentUnpack(word[3])
    near(occlusion[3], 1, 'all open: the lighting reads its light')
    near(occlusion[1], 1, 'along its normal')
    return words.unpackLight(word[0]).map((c) => c * exposure)
  }
  // Two images of light, the longest of occlusion: red a fifth, green full, blue where the filter stands in; eight: none.
  const cases: [string, number, number[]][] = [
    ['young', 2, [0.2, 1, 1]],
    ['settled', 8, [0.8, 1, 0]],
  ]
  for (const [what, frames, expected] of cases) {
    const counts = shown({ light: 1, occlusion: 0.9, frames, occlusionFrames: LONGEST, aside: true })
    for (const [k, c] of expected.entries()) near(counts[k], c, `${what}, channel ${k}`, 0.01)
  }
})

test('the young history’s one law: the weighted tonemap and back, the fade, the reach and the taps by the count, the edge weight', () => {
  const run = shaderRun<{
    weightedTonemap: (c: number[], heavy: number) => number[]
    weightedUntonemap: (c: number[], heavy: number) => number[]
    youngShare: (frames: number, settled: number) => number
    youngRadius: (tile: number, frames: number) => number
    youngTaps: (most: number, least: number, frames: number) => number
    edgeWeight: (scale: number, away: number, across: number) => number
  }>(wgslModule(...Object.values(law)), Object.keys(law), {})
  near(run.weightedTonemap([1, 1, 1], 2)[0], 1 / 3, 'c / (1 + heavy · L)', 1e-6)
  near(run.weightedUntonemap([1 / 3, 1 / 3, 1 / 3], 2)[0], 1, 'and back', 1e-5)
  assert.deepEqual([0, 2, 8, 10].map((n) => run.youngShare(n, 8)), [1, 0.75, 0, 0])
  near(run.youngRadius(16, 3), 8, 'the tile over √(n + 1)', 1e-6)
  assert.deepEqual([0, 1, 3, 7].map((n) => run.youngTaps(16, 4, n)), [16, 8, 4, 4])
  near(run.edgeWeight(-5000, 0, 0.5), 0.25, 'on the plane: the agreement squared', 1e-6)
  near(run.edgeWeight(-5000, 0.01, 1), Math.SQRT1_2, '2^(scale · away²)', 1e-6)
})

test('the light is averaged tonemapped by how young it is at the image’s exposure: one bright pixel lights its dim neighbours little', () => {
  const seen = filterField({ light: 4, occlusion: 0.9, frames: 0 }, { light: 0.25, occlusion: 0.5, frames: 0 }, undefined, {
    preExposure: 4,
  })
  // The plain mean would be 0.47, the tonemap at an exposure of one 0.31.
  near(seen.light, blend([[4, 1], [0.25, 16]], 4), 'tonemapped at the exposure', 0.006)
})

test('the open sky’s direction, with the bent normal, is its neighbours’ weighed sum; without it the pixel’s own', () => {
  const own = { light: 1, occlusion: 0.9, frames: 0 }
  const tilted = { light: 0.5, occlusion: 0.5, frames: 0, sky: [0.6, 0.8, 0] }
  // Its own (0, 0.9, 0) and sixteen (0.3, 0.4, 0), each with its amount: (4.8, 7.3, 0) over 17, an amount of 8.9 / 17.
  const bent = filterField(own, tilted).sky!
  near(bent[0], 4.8 / Math.hypot(4.8, 7.3), 'the weighed sum’s direction', 0.01)
  near(bent[3], 8.9 / 17, 'its amount', 0.003)
  const plain = filterField(own, tilted, undefined, { bentNormal: false }).sky!
  near(plain[0], 0, 'the level without the bent normal keeps the pixel’s own', 0.01)
  near(plain[3], 8.9 / 17, 'and the same amount', 0.003)
})

test('an occlusion younger than the light is read over the occlusion’s footprint, each neighbour by the images its occlusion holds', () => {
  const own = { light: 1, occlusion: 0.9, frames: 8, occlusionFrames: 0 }
  const seen = filterField(own, { light: 0.5, occlusion: 0.5, frames: 8, occlusionFrames: 2 })
  assert.equal(seen.stored![0], written(own).word[0], 'the settled light kept as written')
  // Sixteen taps (the younger count's), each of three samples, against the pixel's one.
  near(seen.occlusion, (0.9 + 16 * 3 * 0.5) / 49, 'sixteen neighbours of three samples each', 0.003)
})

test('the light reads no neighbour past its own footprint, though the occlusion’s younger one reaches further', () => {
  // Light of two images: a radius of 16 / √3, under the taps at 0.9 · 16 the occlusion of none reads.
  const seen = filterField(
    { light: 1, occlusion: 0.9, frames: 2, occlusionFrames: 0 },
    { light: 0.25, occlusion: 0.5, frames: 0 },
  )
  near(seen.light, 1, 'its own light alone', 0.01)
})

test('a neighbour whose normal lies half the half angle away weighs a quarter: (1 − angle / half angle)²', () => {
  const N = [Math.sin(0.5), Math.cos(0.5), 0]
  const seen = filterField({ light: 1, occlusion: 0.9, frames: 0 }, { light: 0.25, occlusion: 0.5, frames: 0, N })
  near(seen.light, blend([[1, 1], [0.25, 16 * 0.25]], 1), 'sixteen neighbours at a quarter each', 0.01)
})

test('a pixel that holds its own keeps its rough specular word as written: it is its lobe’s', () => {
  const own = { light: 1, occlusion: 0.9, frames: 0, rough: 0.5 }
  const seen = filterField(own, { light: 0.5, occlusion: 0.5, frames: 0, rough: 0.25 })
  assert.equal(seen.stored![1], written(own).word[1])
})

test('a tap that lands left of the image’s first column is off the image, not folded onto it', () => {
  // A probe tile of 32: one tap 20.96 pixels left of the pixel (20, 20), at −0.46 once rounded to its texel; the others far off the image.
  const seen = filterField({ light: 1, occlusion: 0.9, frames: 0 }, { light: 0.25, occlusion: 0.5, frames: 0 }, undefined, {
    tile: 32,
    tap: (k) => (k === 0 ? [-20.96 / 32, 0] : [-1.5, 0]),
  })
  near(seen.light, 1, 'no neighbour: its own light', 0.01)
})

test('where the young history’s words are not held, the temporal pass sets no pixel aside and lists no tile: the image of before it', () => {
  const young = temporalPixel({ fresh: [1, 1, 1, 0.5], occlusion: [0, 1, 0, 0.9], hood: [] }, F.temporal | F.occlusion | F.occlusionTemporal)
  assert.equal(young.frames, 0, 'a young pixel')
  assert.equal(young.aside, false)
  assert.equal(young.youngTiles.count, 0)
  assert.ok(young.youngMarks.every((mark) => mark === 0))
  const viewed = temporalPixel(
    { fresh: [1, 1, 1, 0.5], occlusion: [0, 1, 0, 0.9], hood: [] },
    F.temporal | F.occlusion | F.occlusionTemporal | F.historyView,
  )
  assert.equal(viewed.aside, false, 'nor under the view of the history’s frames')
})
