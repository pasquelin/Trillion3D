// The view probes' young history run in JavaScript (`shaderRun`) on a field of pixels the tests write: the words the temporal pass
// writes of a pixel, the textures of a run, the filter over a listed tile and the copy of the words set aside, and the means the tests
// expect (`viewProbeYoungFilter.test.ts`, `viewProbeYoungLaw.test.ts`, `viewProbeYoungAside.test.ts`,
// `viewProbeYoungCopy.test.ts`, `viewProbeHistoryFramesView.test.ts`).
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { packLight, unpackLight } from '../../gpu/core/smallFloatWgsl.ts'
import { SP_ASIDE, SP_BENT_WGSL, spHistory } from './screen/historyWgsl.ts'
import { youngCopyShader, youngShader } from '../../modules/bounce/kit.fixture.ts'
import { LONGEST } from './temporalPixel.fixture.ts'

/** A pixel of the field: its light, its occlusion's amount (the open sky straight up), its counts (the light's, the occlusion's), the
 *  mean of its occlusion's neighbourhood this image (`hood`, its own amount unless named) and its deviation, its depth (its point stands at
 *  that height), its normal and kind; `none` for a pixel that holds nothing; `aside` whether its words are set aside, as the temporal pass
 *  sets them unless named (a count under eight frames). */
export type Pixel = {
  light: number
  occlusion: number
  frames: number
  occlusionFrames?: number
  hood?: number
  deviation?: number
  z?: number
  N?: number[]
  foliage?: boolean
  rough?: number
  none?: boolean
  aside?: boolean
  sky?: number[]
}

export const words = shaderRun<{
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
  spHoodMeanOf: (mean: number) => number
  spHoodMeanHeld: (code: number) => number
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
    'spHoodMeanOf',
    'spHoodMeanHeld',
  ],
  { sp: { counts: [LONGEST, 0, 0, 0] } },
)

/** Whether the temporal pass sets the words of a pixel of `frames` and `occlusionFrames` aside: one of them under eight frames. */
export const asideOf = (frames: number, occlusionFrames: number) =>
  Math.min(frames, occlusionFrames) < 8

/** The words and shading the temporal pass writes of `p`. */
export const written = (p: Pixel) => ({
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
      // A pixel that holds nothing keeps no neighbourhood: the temporal pass writes its counts none.
      (p.none ? 0 : words.spHoodMeanOf(p.hood ?? p.occlusion)) |
      ((p.aside ?? asideOf(p.frames, p.occlusionFrames ?? p.frames)) ? SP_ASIDE : 0)) >>>
      0,
  ],
  z: p.z ?? 0,
})

/** The pixel the tests filter: the fifth of the tile (2, 2) of a 64 by 64 image. */
export const AT = [20, 20]

/** A texture of a run: what it holds at a texel — `base` of the texel where nothing was stored there — and the texels stored. */
export function texture(base: (t: number[]) => number[] = () => [0, 0, 0, 0]) {
  const texels = new Map<string, number[]>()
  const key = (t: number[]) => `${t[0]},${t[1]}`
  return {
    texels,
    load: (t: number[]) => texels.get(key(t)) ?? base(t),
    store: (t: number[], value: number[]) => void texels.set(key(t), value),
    at: (t: number[]) => texels.get(key(t)),
  }
}
export type Texture = ReturnType<typeof texture>

/** The loads and stores of a run, on the textures it names. */
const texels = {
  textureLoad: (texture: Texture, t: number[]) => texture.load(t),
  textureStore: (texture: Texture, t: number[], value: number[]) => texture.store(t, value),
}

/** What the temporal pass wrote of a field whose pixel `AT` is `own` and every other `other` (or `other` of the texel): the history of this
 *  turn, the shading and the depths, and what it wrote at a texel (`writtenAt`). */
export function fieldOf(own: Pixel, other: Pixel | ((t: number[]) => Pixel)) {
  const at = (t: number[]) =>
    written(t[0] === AT[0] && t[1] === AT[1] ? own : typeof other === 'function' ? other(t) : other)
  return {
    words: texture((t) => at(t).word),
    shading: texture((t) => [...at(t).shading, 0, 0]),
    depth: texture((t) => [at(t).z, 0, 0, 0]),
    writtenAt: at,
  }
}

/** The young history's filter over the tile (2, 2) of `field`, listed and marked — its first pixel, which clears the mark, and `AT`, or
 *  every pixel of it where `whole` —, the material's occlusion `material` of a texel (none unless named), the parameters' flags `flags`
 *  and the lighting's exposure `exposure`: the filtered words it writes (`filtered`), the history's words it sets aside (`aside`, the
 *  history's other turn) and the young tiles' marks it leaves. */
export function filterOf(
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
    sp: {
      size: [64, 64, tile, 0],
      counts: [LONGEST, 0, 0, 0],
      mode: [0, 0, flags, 0],
      frames: [0, 0, 0, 0],
      foliage: [0.7, 1, 0, 1],
    },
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
export function filterField(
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
export function copyOver(
  shading: Texture,
  source: Texture,
  target: Texture,
  tiles: number[][],
  size = [64, 64],
) {
  const { youngCopy } = shaderRun<{
    youngCopy: (wg: number[], groups: number[], local: number[]) => void
  }>(youngCopyShader(), ['youngCopy'], {
    sp: { size: [64, 64, 16, 0], counts: [LONGEST, 0, 0, 0] },
    youngTiles: {
      x: tiles.length,
      y: 1,
      one: 1,
      count: tiles.length,
      entries: tiles.map(([x, y]) => x | (y << 16)),
    },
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

export const near = (a: number | undefined, b: number, what: string, within = 3e-3) =>
  assert.ok(a !== undefined && Math.abs(a - b) <= within, `${what}: ${a} against ${b}`)

/** The mean of lights by their weights, tonemapped by `heavy` (how young, times the exposure) and back, as the filter takes it. */
export const blend = (samples: [number, number][], heavy: number) => {
  const m =
    samples.reduce((sum, [c, w]) => sum + (w * c) / (1 + heavy * c), 0) /
    samples.reduce((sum, [, w]) => sum + w, 0)
  return m / (1 - heavy * m)
}

/** Sixteen neighbours on the pixel's plane, each of `n` frames, weigh one each: the tonemapped mean of the pixel's light and theirs. */
export const mean = (own: number, theirs: number, ownWeight: number, taps: number) => {
  const t = (c: number) => c / (1 + c)
  const m = (ownWeight * t(own) + taps * t(theirs)) / (ownWeight + taps)
  return m / (1 - m)
}
