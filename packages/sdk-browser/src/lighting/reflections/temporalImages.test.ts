// The images a reflection's history holds at most (`temporalMostImages`, through `temporalPixel`, run in JavaScript by `shaderRun`): a
// near mirror's history read from its hit through the Catmull-Rom holds as many as keep it as sharp as the short law read bilinearly,
// the setting's at most; one read from its surface or bilinearly, and a true mirror's, the short law, two lerped up to the setting's by
// the roughness over the mirror's; a block of pixels a ray and a rough lobe, the setting's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { temporalPixelOf } from './temporalPixel.fixture.ts'

const IDENTITY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-5, `${what}: ${a} against ${b}`)
/** The images past the first a history read through the Catmull-Rom holds for each one read bilinearly holds, at the same share of
 *  half Nyquist kept in steady motion: what one read loses there, √½ kept bilinearly, 1.25 √½ through the Catmull-Rom. */
const SHARP = (1 - Math.SQRT1_2) / (1 - 1.25 * Math.SQRT1_2)

/** The images a pixel of roughness `rough` counts, traced at full resolution, the setting twelve images: the history read from its
 *  hit holds `hit` (in red), the one read from its surface `surface`, each of eleven images, the neighbourhood centred on 0.5 with an
 *  extent of 0.1; each read sharp where asked to (`sharp`), unless `bilinear` (a texel of the Catmull-Rom without a history). `reads`
 *  takes, read by read, whether it was asked sharp and whether it was the surface's. */
function counted(rough: number, hit: number, surface: number, bilinear = false, reads: boolean[][] = []) {
  return temporalPixelOf(rough, {
    reflectionView: {
      traced: [1, 0, 0, 0],
      temporal: [0, 0, 0, 0],
      denoise: [12, 1, 0.03, 10],
      radianceViewProj: IDENTITY,
      viewProj: IDENTITY,
    },
    reflectionDone: () => true,
    view: { preExposure: [1, 0, 0, 0] },
    interleavedGradientNoise: () => 0.5,
    temporalOwnMotion: () => [0, 0],
    temporalOwnDepth: () => 0,
    temporalIn: {},
    textureLoad: () => [0, 0, 0, 0],
    freshHit: () => 20,
    temporalHistory: (...args: unknown[]) => {
      const [fromSurface, sharp] = [args[2] as boolean, args[6] as boolean]
      reads.push([sharp, fromSurface])
      return {
        radiance: [fromSurface ? surface : hit, 0, 0],
        moment: 0,
        count: 11,
        valid: true,
        sharp: sharp && !bilinear,
      }
    },
    reflectionBlock: () => [1, 1],
    reflectionJitter: () => [0, 0],
    temporalWindow: () => ({ centre: [0.5, 0, 0], extent: [0.1, 0.1, 0.1] }),
  }).count
}

test('a near mirror’s hit’s history read sharp holds 1 + 2.52 times the short law’s images past the first, the setting’s at most; read from its surface or bilinearly, the short law; a true mirror’s, the short law', () => {
  // Roughness 0.02, the hit's history at the neighbourhood's centre, read sharp: the short law's 2 + 10 · 0.02 / 0.05 = 6 make
  // 1 + 5 · 2.52 = 13.6, held to the setting's twelve; its eleven images and this one.
  assert.equal(counted(0.02, 0.5, 0.9), 12)
  // Roughness 0.01: 4 short, 1 + 3 · 2.52 = 8.57 sharp.
  near(counted(0.01, 0.5, 0.9), 1 + 3 * SHARP, 'roughness 0.01')
  // Read bilinearly (a texel of the cross without a history): the short law.
  near(counted(0.02, 0.5, 0.9, true), 6, 'read bilinearly')
  // The surface's history at the centre: 0.8 of it and a fifth of the hit's, 0.58, held to 0.52 by the extent, trusted at
  // 0.75 · (1 − 0.06 / 0.1) + 0.25 = 0.55: 11 · 0.55 + 1 = 7.05 images, held to 6.
  near(counted(0.02, 0.9, 0.5), 6, 'read from its surface')
  // A true mirror: two, though its hit's history matches.
  assert.equal(counted(0, 0.5, 0.9), 2)
})

test('a near mirror’s hit’s history alone is asked sharp: not its surface’s, not a true mirror’s, not a lobe past the mirror’s roughness', () => {
  const asked = (rough: number) => {
    const reads: boolean[][] = []
    counted(rough, 0.5, 0.9, false, reads)
    return reads
  }
  assert.deepEqual(asked(0.02), [
    [true, false],
    [false, true],
  ])
  for (const rough of [0, 0.06, 0.2])
    assert.deepEqual(asked(rough), [
      [false, false],
      [false, true],
    ])
})

test('a block of pixels a ray and a lobe past the mirror’s roughness hold the setting’s images, whichever history they carry', () => {
  const most = (rough: number, sharp: boolean, block: number[]) =>
    shaderRun<{ temporalMostImages: (rough: number, sharp: boolean) => number }>(
      wgslModule(REFLECTION_TEMPORAL_WGSL),
      ['temporalMostImages'],
      { reflectionView: { denoise: [12, 1, 0.03, 10] }, reflectionBlock: () => block },
    ).temporalMostImages(rough, sharp)
  for (const sharp of [false, true]) {
    assert.equal(most(0, sharp, [2, 2]), 12, 'a block of 2 × 2 pixels')
    assert.equal(most(0.02, sharp, [2, 1]), 12, 'the checkerboard')
    assert.equal(most(0.4, sharp, [1, 1]), 12, 'a rough lobe')
  }
})
