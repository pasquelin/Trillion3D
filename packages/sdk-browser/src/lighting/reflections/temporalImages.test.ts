// The images a reflection's history holds at most (`temporalMostImages`, through `temporalPixel`, run in JavaScript by `shaderRun`), its
// histories read as the shipped text reads them (`temporalHistory`, no stand-in): a near mirror's history read from a hit whose motion is
// known, at rest or through the Catmull-Rom, holds as many as keep it as sharp as the short law read bilinearly, the setting's at most;
// one read from its surface, from a hit whose motion is not known or bilinearly, and a true mirror's, the short law, two lerped up to the
// setting's by the roughness over the mirror's; a block of pixels a ray and a rough lobe, the setting's. A hit's history is read where it
// holds this mirror alone, and is never weighed against a surface's history that holds none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { temporalPixelOf } from './temporalPixel.fixture.ts'

const IDENTITY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-5, `${what}: ${a} against ${b}`)
/** The images past the first a history read through the Catmull-Rom holds for each one read bilinearly holds, at the same share of
 *  half Nyquist kept in steady motion: what one read loses there, √½ kept bilinearly, 1.25 √½ through the Catmull-Rom. */
const SHARP = (1 - Math.SQRT1_2) / (1 - 1.25 * Math.SQRT1_2)

/** The last image's drawn size, and the depth of the mirror, the plane z = 0 facing +z, in the last view. */
const SIZE = [64, 32]
const MIRROR = 10
/** The last view, orthographic and oblique: a world point (x, y, z) at device (x / 4 + z / 160 + bx, y / 4 + by), its depth 10 − z, so
 *  that the pixel's point, the origin, stands at the centre of texel (20, 10) — or half a texel right of it where the view `moved` —, and
 *  its hit's image 20 m behind the mirror four pixels left of it, at texel (16, 10). The rays of that view lean along (−1/40, 0, 1). */
function lastView(moved: boolean) {
  const bx = 20.5 / 32 - 1 + (moved ? 1 / 64 : 0)
  const m = [0.25, 0, 0, 0, 0, 0.25, 0, 0, 1 / 160, 0, -1, 0, bx, 1 - 10.5 / 16, MIRROR, 1]
  return { radianceViewProj: new Mat(m), radianceInverse: new Mat([...invertMatrix4(new Float64Array(16), m)]) }
}

/** A history texel as the stand-ins tell it: its light (in red), whether it holds, its moment, its count, its depth. */
type Texel = [number, number, number, number, number]

/** How a test runs the pixel: whether the view `moved` half a texel since the last image, its hit's motion (`temporalHitMotion`:
 *  `known`, the image's `shift`; known and none by default), the texels whose history is missing (`missing`) or an occluder's
 *  (`occluded`, at half the mirror's depth), and the texels each read loaded (`loads`). */
interface Run {
  moved?: boolean
  known?: boolean
  shift?: number[]
  missing?: (x: number) => boolean
  occluded?: (x: number) => boolean
  loads?: number[][]
}

/** The images a pixel of roughness `rough` counts, traced at full resolution, its point the origin seen along +z on the mirror, its hit
 *  20 m on, the setting twelve images: the texels left of x = 18 hold its hit's history, `hit` (in red), the others its surface's,
 *  `surface`, each of eleven images at the mirror's depth; the neighbourhood centred on 0.5 with an extent of 0.1. */
function stored(rough: number, hit: number, surface: number, run: Run = {}) {
  const { moved = false, known = true, shift = [0, 0, 0], loads = [] } = run
  const { missing = () => false, occluded = () => false } = run
  const HISTORY = {}
  const texel = ([x]: number[]): Texel => [
    x! <= 18 ? hit : surface,
    missing(x!) ? 0 : 1,
    0,
    11,
    occluded(x!) ? MIRROR / 2 : MIRROR,
  ]
  return temporalPixelOf(rough, {
    reflectionView: {
      traced: [1, 0, 0, 0],
      temporal: [0, 0, 0, 0],
      denoise: [12, 1, 0.03, 10],
      radiance: [...SIZE, 0, 0],
      jitter: [0, 0, 0, 0],
      slab: [0.01, 0, 1, 0],
      viewProj: IDENTITY,
      ...lastView(moved),
    },
    historyIn: HISTORY,
    reflectionDone: () => true,
    view: { preExposure: [1, 0, 0, 0] },
    interleavedGradientNoise: () => 0.5,
    temporalOwnMotion: () => [0, 0],
    temporalOwnDepth: () => 0,
    temporalIn: {},
    textureLoad: (texture: object, at: number[]) =>
      texture === HISTORY ? (loads.push([at[0]!, at[1]!]), texel(at)) : [0, 0, 0, 0],
    historyValid: (t: Texel) => t[1] > 0,
    texelRadiance: (t: Texel) => [t[0], 0, 0],
    historyMoment: (t: Texel) => t[2],
    historyCount: (t: Texel) => t[3],
    historyDepth: (t: Texel) => t[4],
    reflectionDenoised: (c: number[]) => c,
    freshHit: () => 20,
    temporalHitMotion: () => ({ known, shift }),
    reflectionBlock: () => [1, 1],
    reflectionJitter: () => [0, 0],
    temporalWindow: () => ({ centre: [0.5, 0, 0], extent: [0.1, 0.1, 0.1] }),
  })
}
const counted = (rough: number, hit: number, surface: number, run: Run = {}) =>
  stored(rough, hit, surface, run).count

test('a near mirror’s hit’s history read sharp holds 1 + 2.52 times the short law’s images past the first, the setting’s at most; read from its surface or bilinearly, the short law; a true mirror’s, the short law', () => {
  for (const moved of [false, true]) {
    // Roughness 0.02, the hit's history at the neighbourhood's centre, read at rest or through the Catmull-Rom: the short law's
    // 2 + 10 · 0.02 / 0.05 = 6 make 1 + 5 · 2.52 = 13.6, held to the setting's twelve; its eleven images and this one.
    assert.equal(counted(0.02, 0.5, 0.9, { moved }), 12)
    // Roughness 0.01: 4 short, 1 + 3 · 2.52 = 8.57 sharp.
    near(counted(0.01, 0.5, 0.9, { moved }), 1 + 3 * SHARP, 'roughness 0.01')
    // The surface's history at the centre: 0.8 of it and a fifth of the hit's, 0.58, held to 0.52 by the extent, trusted at
    // 0.75 · (1 − 0.06 / 0.1) + 0.25 = 0.55: 11 · 0.55 + 1 = 7.05 images, held to 6.
    near(counted(0.02, 0.9, 0.5, { moved }), 6, 'read from its surface')
    // A true mirror: two, though its hit's history matches.
    assert.equal(counted(0, 0.5, 0.9, { moved }), 2)
  }
  // Read bilinearly in motion (texel 15, the Catmull-Rom's left tap, holds none): the short law.
  near(counted(0.02, 0.5, 0.9, { moved: true, missing: (x) => x === 15 }), 6, 'read bilinearly')
  // Roughness 0.05, the mirror's: the short law is the setting's.
  assert.equal(counted(0.05, 0.5, 0.9, { moved: true, known: false }), 12)
})

test('a near mirror’s hit whose motion is not known — off the screen, behind something, on a moving mirror — keeps the short law, at rest as in motion, read where a still hit’s image would stand', () => {
  for (const moved of [false, true]) {
    const loads: number[][] = []
    near(counted(0.02, 0.5, 0.9, { moved, known: false, loads }), 6, 'the short law')
    // Its hit read first, where its image stands: texel 16 alone at rest (a still read is sharp, yet not known), its four in motion.
    assert.deepEqual(loads[0], [16, 10])
    assert.equal(loads.length, moved ? 8 : 2, `${loads}`)
  }
})

test('a near mirror’s hit followed on the screen is read where its image stood: its image less the shift its motion mirrored gives', () => {
  const loads: number[][] = []
  // Half a metre: four pixels further left, texel 12.
  assert.equal(counted(0.02, 0.5, 0.9, { shift: [0.5, 0, 0], loads }), 12)
  assert.deepEqual(loads[0], [12, 10])
})

test('a near mirror’s hit’s history alone is read sharp, where its motion is known: not its surface’s, not a true mirror’s, not a lobe past the mirror’s roughness', () => {
  const read = (rough: number) => {
    const loads: number[][] = []
    counted(rough, 0.5, 0.9, { moved: true, loads })
    return loads.length
  }
  // Twelve texels for the hit's history, four for the surface's.
  assert.equal(read(0.02), 16)
  // The mirror's roughness itself, 0.05, is no near mirror's.
  for (const rough of [0, 0.05, 0.06, 0.2]) assert.equal(read(rough), 8, `${rough}`)
})

test('a hit’s history is read where it holds this mirror: an uncovered pixel whose hit’s texels an occluder held keeps no history; with none of its surface’s, the hit’s is its own, never weighed against that one’s black', () => {
  // The surface's texels hold none (uncovered), the hit's an occluder's of eleven images: no history at all, at rest or in motion.
  for (const moved of [false, true]) {
    const uncovered = { moved, missing: (x: number) => x > 18, occluded: (x: number) => x <= 18 }
    const pixel = stored(0.02, 0.5, 0.9, uncovered)
    assert.equal(pixel.count, 0)
    near(pixel.light[0]!, 0.5, 'the resolved light')
  }
  // The surface's texels hold none, the hit's this mirror's at 1.2: farther from the centre than black, yet the hit's alone — held to
  // 0.6, trusted at 0.25: 11 · 0.25 + 1 = 3.75 images, where it took 0.8 of the black's and counted one.
  const alone = stored(0.02, 1.2, 0.9, { missing: (x) => x > 18 })
  near(alone.count, 3.75, 'the hit’s alone')
  near(alone.light[0]!, 0.6 + (0.5 - 0.6) / 3.75, 'its light')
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
