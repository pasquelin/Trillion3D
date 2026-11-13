// The screen probes' young history's filter (`youngWgsl.ts`, run in JavaScript by `shaderRun`) on a field of pixels the test writes, and the
// temporal pass's part of it: the words the lighting reads, the footprint's law, its stops, the material's occlusion kept apart, a settled
// pixel passed through bit for bit, and the tiles listed once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { packLight, unpackLight } from '../../gpu/core/smallFloatWgsl.ts'
import { resetYoungTiles } from './screen/encode.ts'
import { SP_BENT_WGSL, spHistory } from './screen/historyWgsl.ts'
import { youngShader } from './screen/youngWgsl.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

/** A pixel of the field: its light, its occlusion's amount (the open sky straight up), its counts (the light's, the occlusion's), the
 *  deviation of its occlusion's neighbourhood, its depth (its point stands at that height), its normal and kind; `none` for a pixel that holds nothing. */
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
}

const words = shaderRun<{
  packLight: (c: number[]) => number
  unpackLight: (word: number) => number[]
  spBentPack: (v: number[]) => number
  spBentUnpack: (word: number) => number[]
  spShadingPack: (N: number[], foliage: boolean) => number
  spFramesOf: (frames: number, fast: number, occlusion: number) => number
  spDeviationOf: (deviation: number) => number
}>(
  wgslModule(packLight, unpackLight, SP_BENT_WGSL, spHistory(9, 10, 8)),
  ['packLight', 'unpackLight', 'spBentPack', 'spBentUnpack', 'spShadingPack', 'spFramesOf', 'spDeviationOf'],
  { sp: { counts: [LONGEST, 0, 0, 0] } },
)

/** The words and shading the temporal pass writes of `p`. */
const written = (p: Pixel) => ({
  word: p.none
    ? [0, 0, 0, 0]
    : [
        words.packLight([p.light, p.light, p.light]),
        words.packLight([p.rough ?? 0, p.rough ?? 0, p.rough ?? 0]),
        words.packLight([p.light, p.light, p.light]),
        words.spBentPack([0, p.occlusion, 0]),
      ],
  shading: [
    words.spShadingPack(p.N ?? [0, 1, 0], p.foliage ?? false),
    (words.spFramesOf(p.frames, 0, p.occlusionFrames ?? p.frames) | words.spDeviationOf(p.deviation ?? 0)) >>> 0,
  ],
  z: p.z ?? 0,
})

/** The pixel the tests filter: the fifth of the tile (2, 2) of a 64 by 64 image. */
const AT = [20, 20]

/** The young history's filter run over a field whose pixel `AT` is `own` and every other `other` (or `otherAt` of the texel), the
 *  material's occlusion `material` of a texel (none unless named): the words it stores at the pixel, none where it keeps the temporal pass's,
 *  and the young tiles' marks it leaves. */
function filterField(own: Pixel, other: Pixel | ((t: number[]) => Pixel), material?: (t: number[]) => number[]) {
  const wordsIn = {},
    shadingIn = {},
    depthIn = {},
    displayOut = {}
  const at = (t: number[]) =>
    written(t[0] === AT[0] && t[1] === AT[1] ? own : typeof other === 'function' ? other(t) : other)
  let stored: number[] | undefined
  const youngMarks = new Array<number>(64).fill(0)
  youngMarks[2 * 8 + 2] = 1
  const { youngFilter } = shaderRun<{
    youngFilter: (wg: number[], groups: number[], local: number[]) => void
  }>(youngShader([4, 2], true), ['youngFilter'], {
    sp: { size: [64, 64, 16, 0], counts: [LONGEST, 0, 0, 0], mode: [0, 0, 0, 0], frames: [0, 0, 0, 0], foliage: [0.7, 1, 0, 1] },
    view: { preExposure: [1, 0, 0, 0] },
    youngTiles: { x: 1, y: 1, one: 1, count: 1, entries: [2 | (2 << 16)] },
    youngMarks,
    wordsIn,
    shadingIn,
    depthIn,
    displayOut,
    // The point a pixel shows stands at the height of its depth: the field is the plane y = 0 but where a pixel's depth lifts it.
    worldAt: (p: number[], z: number) => [p[0] * 0.01, z, p[1] * 0.01],
    spDepthOf: () => 10,
    ...(material && { spMaterialOf: material }),
    blueNoiseScalar: () => 0.5,
    blueNoiseVec2: () => [0, 0],
    // The disc's taps on a ring at 0.9 of the radius.
    reflectionReuseTap: (k: number, taps: number) => [
      0.9 * Math.cos((2 * Math.PI * k) / taps),
      0.9 * Math.sin((2 * Math.PI * k) / taps),
    ],
    textureLoad: (texture: object, t: number[]) => {
      const pixel = at(t)
      if (texture === wordsIn) return pixel.word
      if (texture === shadingIn) return [...pixel.shading, 0, 0]
      return [pixel.z, 0, 0, 0]
    },
    textureStore: (_texture: object, t: number[], value: number[]) => {
      if (t[0] === AT[0] && t[1] === AT[1]) stored = value
    },
  })
  // The tile's first pixel, which clears its mark, then the pixel.
  youngFilter([0, 0, 0], [1, 1, 1], [0, 0, 0])
  youngFilter([0, 0, 0], [1, 1, 1], [AT[0] - 16, AT[1] - 16, 0])
  return {
    stored,
    youngMarks,
    light: stored && words.unpackLight(stored[0])[0],
    occlusion: stored && words.spBentUnpack(stored[3])[3],
    rough: stored && words.unpackLight(stored[1])[0],
  }
}

const near = (a: number | undefined, b: number, what: string, within = 3e-3) =>
  assert.ok(a !== undefined && Math.abs(a - b) <= within, `${what}: ${a} against ${b}`)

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

test('a pixel whose light and occlusion are settled is passed through bit for bit: the filter stores nothing and the temporal pass wrote the history’s words', () => {
  const seen = filterField({ light: 1, occlusion: 0.9, frames: 8, occlusionFrames: 10 }, { light: 0.5, occlusion: 0.5, frames: 0 })
  assert.equal(seen.stored, undefined, 'nothing stored over the temporal pass’s words')
  const settled = temporalPixel({
    fresh: [1, 1, 1, 0.01],
    occlusion: [0, 1, 0, 0.6],
    hood: [[0, 1, 0, 0.6], [0.2, 0.2, 0.2, 0.2]],
    kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.5], counts: [LONGEST, 0, LONGEST] },
  })
  assert.deepEqual(settled.display, settled.word, 'the words the lighting reads are the history’s')
  assert.equal(settled.youngTiles.count, 0, 'and its tile is not listed')
  assert.ok(settled.youngMarks.every((mark) => mark === 0))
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
  }>(youngShader([4, 2], true), ['spYoungFootprint'], { sp: { size: [64, 64, 16, 0], counts: [LONGEST, 0, 0, 0] } })
  const law = [0, 1, 3, 7, 8, 10].map((n) => spYoungFootprint(n))
  assert.deepEqual(law.map((f) => f.taps), [16, 8, 4, 4, 4, 4])
  law.forEach((f, i) => near(f.radius, 16 / Math.sqrt([0, 1, 3, 7, 8, 10][i] + 1), `radius ${i}`, 1e-6))
  near(law[0].halfAngle, 1, 'a radian with no frame', 1e-6)
  near(law[5].halfAngle, 0.35, '0.35 for the longest', 1e-6)
  assert.deepEqual(law.map((f) => f.young), [1, 7 / 8, 5 / 8, 1 / 8, 0, 0])
  // A history held to fewer frames than eight is settled at its longest.
  const short = shaderRun<{ spYoungFootprint: (frames: number) => { young: number } }>(
    youngShader([4, 2], true),
    ['spYoungFootprint'],
    { sp: { size: [64, 64, 16, 0], counts: [4, 0, 0, 0] } },
  )
  assert.equal(short.spYoungFootprint(4).young, 0)
})

test('the temporal pass writes a young pixel’s words for the lighting as they are and lists its tile once, the first to mark it', () => {
  const young = temporalPixel({ fresh: [1, 1, 1, 0.5], occlusion: [0, 1, 0, 0.9], hood: [] })
  assert.deepEqual(young.display, young.word)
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
