// The screen probes' young history's filter (`youngWgsl.ts`) and its one law (`youngHistory.ts`) on a field of pixels the tests write:
// the neighbours on the pixel's plane, normal and kind, the footprint's law, its stops, the material's occlusion kept apart, the tonemap,
// the bent normal, the taps off the image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { youngShader } from './screen/youngWgsl.ts'
import * as law from '../../../../math/src/wgsl/youngHistory.ts'
import { LONGEST } from './temporalPixel.fixture.ts'
import {
  type Pixel,
  written,
  AT,
  filterField,
  near,
  blend,
  mean,
} from './screenProbeYoung.fixture.ts'

test('a pixel with no frame amid sixteen neighbours on its plane shows their light and occlusion, not its own noise', () => {
  // Its one sample of occlusion, 0.9, is the noise of a neighbourhood whose mean this image is 0.5 (its deviation 0.2): the neighbours
  // agree with that mean, not with the sample — held to the sample, 0.5 lies two deviations off and the mean would be 0.7.
  const own = { light: 1, occlusion: 0.9, frames: 0, hood: 0.5, deviation: 0.2 }
  const seen = filterField(own, { light: 0.5, occlusion: 0.5, frames: 0 })
  near(seen.occlusion, (0.9 + 16 * 0.5) / 17, 'occlusion: its one sample among sixteen')
  assert.ok(Math.abs(seen.occlusion! - 0.5) <= 0.05, `0.5 within 0.05: ${seen.occlusion}`)
  near(seen.light, mean(1, 0.5, 1, 16), 'light, tonemapped', 0.02)
  assert.deepEqual(seen.setAside, written(own).word, 'its history’s words set aside as written')
  assert.equal(seen.youngMarks[2 * 8 + 2], 0, 'the tile’s mark is cleared for the next image')
})

test('a pixel the wheel just uncovered in its contact shadow keeps its shadow from its first image, amid the settled open sky of the road round it', () => {
  // The road under the car (nine taps, above and level with the pixel) is settled at 0.6, the open road round the car (seven, below) at
  // 1, both of eleven images on the pixel's plane; the pixel's one sample is 0.62, its neighbourhood this image 0.6 ± 0.15. Taking every
  // neighbour as it stands, by its images, it read (0.62 + 99 · 0.6 + 77)/177 = 0.77: a lighter disc for every image its count takes.
  const shadow = { light: 0.5, occlusion: 0.6, frames: 1, occlusionFrames: LONGEST }
  const open = { light: 0.5, occlusion: 1, frames: 1, occlusionFrames: LONGEST }
  const own = { light: 0.5, occlusion: 0.62, frames: 0, hood: 0.6, deviation: 0.15 }
  const seen = filterField(own, (t) => (t[1]! <= AT[1]! ? shadow : open))
  near(
    seen.occlusion,
    0.6,
    'its contact shadow, as its settled neighbours under the car hold it',
    0.01,
  )
})

test('a young pixel that holds a history is held to it, not to one image’s neighbourhood: the neighbours it takes keep still as its 3 × 3 swings', () => {
  // Its occlusion holds three images, 0.6; every neighbour it reads (five taps at that age) settled at 0.65, half a deviation from it; its
  // 3 × 3 of this image swings with the image's noise, 0.45 then 0.65, a deviation of 0.1. Held to that mean, its neighbours weighed a
  // sixteenth, then whole: 0.61, then 0.64, a grain image after image.
  const other = { light: 1, occlusion: 0.65, frames: LONGEST, occlusionFrames: LONGEST }
  const seen = [0.45, 0.65].map(
    (hood) =>
      filterField({ light: 1, occlusion: 0.6, frames: 3, hood, deviation: 0.1 }, other).occlusion!,
  )
  assert.ok(seen[0]! > 0.635, `its neighbours taken, for they agree with its history: ${seen}`)
  near(seen[1], seen[0]!, 'the same at the next image', 1e-6)
})

test('a neighbour two deviations off the pixel’s neighbourhood weighs a sixteenth: 2^(−(difference / deviation)²)', () => {
  // Sixteen neighbours at 0.8 against a neighbourhood of 0.4 ± 0.2, the pixel's own sample 0.4: a sixteenth each, as much as its own.
  const seen = filterField(
    { light: 1, occlusion: 0.4, frames: 0, hood: 0.4, deviation: 0.2 },
    { light: 1, occlusion: 0.8, frames: 0 },
  )
  near(seen.occlusion, (0.4 + 0.8) / 2, 'its own sample and a sixteenth of sixteen', 0.005)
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

test('near a moving object the light is filtered and the settled occlusion kept bit for bit', () => {
  const own = { light: 1, occlusion: 0.9, frames: 2, occlusionFrames: LONGEST }
  const seen = filterField(own, { light: 0.5, occlusion: 0.5, frames: 2, occlusionFrames: LONGEST })
  assert.equal(
    seen.stored![3],
    written(own).word[3],
    'the occlusion word as the temporal pass wrote it',
  )
  // The light of two frames: its own three samples, six neighbours of three samples each kept at (1 − 2/8)², tonemapped by 1 − 2/8.
  const young = 1 - 2 / 8
  const weight = young * young * 3
  const t = (c: number) => c / (1 + young * c)
  const m = (3 * t(1) + 6 * weight * t(0.5)) / (3 + 6 * weight)
  near(seen.light, m / (1 - young * m), 'the light’s own three samples among six neighbours', 0.02)
})

test('a pixel that holds nothing takes its four words from its neighbours, its rough specular too: no hole of light', () => {
  const seen = filterField(
    { light: 0, occlusion: 0, frames: 0, none: true },
    { light: 0.5, occlusion: 0.5, frames: 0, rough: 0.25 },
  )
  near(seen.occlusion, 0.5, 'occlusion')
  near(seen.light, 0.5, 'light', 0.01)
  near(seen.rough, 0.25, 'rough specular', 0.01)
})

test('from its first image on, an occlusion far from the pixel’s reference over its neighbourhood’s deviation weighs nothing', () => {
  const other = { light: 1, occlusion: 0.3, frames: 0 }
  const held = filterField(
    { light: 1, occlusion: 0.9, frames: 2, deviation: 0.05 },
    { ...other, frames: 2 },
  )
  near(held.occlusion, 0.9, 'two frames: 0.6 from its history is twelve deviations, nothing', 5e-3)
  const young = filterField({ light: 1, occlusion: 0.9, frames: 0, deviation: 0.05 }, other)
  near(
    young.occlusion,
    0.9,
    'no frame: the same, where it took (0.9 + 16 · 0.3) / 17 until its second',
    5e-3,
  )
})

test('the material’s occlusion is taken out of every sample and the pixel’s own put back: no texture’s detail is shared', () => {
  // Every pixel's true irradiance is one; the neighbours' material leaves a quarter of it, the pixel's a half.
  const material = (t: number[]) =>
    t[0] === AT[0] && t[1] === AT[1] ? [0.5, 0.5, 0.5] : [0.25, 0.25, 0.25]
  const seen = filterField(
    { light: 0.5, occlusion: 0.5, frames: 0 },
    { light: 0.25, occlusion: 0.5, frames: 0 },
    material,
  )
  near(seen.light, 0.5, 'the pixel’s own darkening, its neighbours’ irradiance', 0.01)
})

test('the footprint’s law: the probe tile over √(frames + 1), sixteen taps over frames + 1 from four, a half angle from a radian, faded out at eight frames', () => {
  const { spYoungFootprint } = shaderRun<{
    spYoungFootprint: (frames: number) => {
      radius: number
      taps: number
      halfAngle: number
      young: number
    }
  }>(youngShader(true), ['spYoungFootprint'], {
    sp: { size: [64, 64, 16, 0], counts: [LONGEST, 0, 0, 0] },
  })
  const law = [0, 1, 3, 7, 8, 10].map((n) => spYoungFootprint(n))
  assert.deepEqual(
    law.map((f) => f.taps),
    [16, 8, 4, 4, 4, 4],
  )
  law.forEach((f, i) =>
    near(f.radius, 16 / Math.sqrt([0, 1, 3, 7, 8, 10][i] + 1), `radius ${i}`, 1e-6),
  )
  near(law[0].halfAngle, 1, 'a radian with no frame', 1e-6)
  near(law[5].halfAngle, 0.35, '0.35 for the longest', 1e-6)
  assert.deepEqual(
    law.map((f) => f.young),
    [1, 7 / 8, 5 / 8, 1 / 8, 0, 0],
  )
  // A history held to fewer frames than eight is settled at its longest.
  const short = shaderRun<{ spYoungFootprint: (frames: number) => { young: number } }>(
    youngShader(true),
    ['spYoungFootprint'],
    { sp: { size: [64, 64, 16, 0], counts: [4, 0, 0, 0] } },
  )
  assert.equal(short.spYoungFootprint(4).young, 0)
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
  near(run.weightedUntonemap([1, 1, 1], 1)[0], 1e4, 'held off the pole, at a ten-thousandth', 1)
  assert.deepEqual(
    [0, 2, 8, 10].map((n) => run.youngShare(n, 8)),
    [1, 0.75, 0, 0],
  )
  near(run.youngRadius(16, 3), 8, 'the tile over √(n + 1)', 1e-6)
  assert.deepEqual(
    [0, 1, 3, 7].map((n) => run.youngTaps(16, 4, n)),
    [16, 8, 4, 4],
  )
  near(run.edgeWeight(-5000, 0, 0.5), 0.25, 'on the plane: the agreement squared', 1e-6)
  near(run.edgeWeight(-5000, 0.01, 1), Math.SQRT1_2, '2^(scale · away²)', 1e-6)
})

test('the light is averaged tonemapped by how young it is at the image’s exposure: one bright pixel lights its dim neighbours little', () => {
  const seen = filterField(
    { light: 4, occlusion: 0.9, frames: 0 },
    { light: 0.25, occlusion: 0.5, frames: 0 },
    undefined,
    {
      preExposure: 4,
    },
  )
  // The plain mean would be 0.47, the tonemap at an exposure of one 0.31.
  near(
    seen.light,
    blend(
      [
        [4, 1],
        [0.25, 16],
      ],
      4,
    ),
    'tonemapped at the exposure',
    0.006,
  )
})

test('the open sky’s direction, with the bent normal, is its neighbours’ weighed sum; without it the pixel’s own', () => {
  const own = { light: 1, occlusion: 0.9, frames: 0, hood: 0.5, deviation: 0.2 }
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
  const own = { light: 1, occlusion: 0.9, frames: 8, occlusionFrames: 0, hood: 0.5, deviation: 0.2 }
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
  const seen = filterField(
    { light: 1, occlusion: 0.9, frames: 0 },
    { light: 0.25, occlusion: 0.5, frames: 0, N },
  )
  near(
    seen.light,
    blend(
      [
        [1, 1],
        [0.25, 16 * 0.25],
      ],
      1,
    ),
    'sixteen neighbours at a quarter each',
    0.01,
  )
})

test('a young pixel’s rough specular is filtered with its light: the diffuse light over pi of a dark rough road, never left at its own one image', () => {
  const other = { light: 0.5, occlusion: 0.5, frames: 0, rough: 0.25 }
  // At its first image: its one sample and sixteen neighbours of one each, tonemapped as its light.
  const first = filterField({ light: 1, occlusion: 0.9, frames: 0, rough: 0.5 }, other)
  near(
    first.rough,
    blend(
      [
        [0.5, 1],
        [0.25, 16],
      ],
      1,
    ),
    'its first image',
    0.01,
  )
  // With two images of its own: its three samples against six neighbours at (1 − 2 / 8)² each, tonemapped at three quarters.
  const young = filterField({ light: 1, occlusion: 0.9, frames: 2, rough: 0.5 }, other)
  near(
    young.rough,
    blend(
      [
        [0.5, 3],
        [0.25, 6 * 0.5625],
      ],
      0.75,
    ),
    'two images of its own',
    0.01,
  )
})

test('a tap that lands left of the image’s first column is off the image, not folded onto it', () => {
  // A probe tile of 32: one tap 20.96 pixels left of the pixel (20, 20), at −0.46 once rounded to its texel; the others far off the image.
  const seen = filterField(
    { light: 1, occlusion: 0.9, frames: 0 },
    { light: 0.25, occlusion: 0.5, frames: 0 },
    undefined,
    {
      tile: 32,
      tap: (k) => (k === 0 ? [-20.96 / 32, 0] : [-1.5, 0]),
    },
  )
  near(seen.light, 1, 'no neighbour: its own light', 0.01)
})
