// The images a reflection's history holds at most (`temporalMostImages`, through `temporalPixel`, run in JavaScript by `shaderRun`), its
// histories read as the shipped text reads them (`temporalHistory`, no stand-in): a near mirror's history read at rest from a hit whose
// motion is known, a still view's one texel, holds the setting's images; one read in motion, from its surface, from a hit whose motion is
// not known, and a true mirror's, the short law, two lerped up to the setting's by the roughness over the mirror's; a block of pixels a
// ray and a rough lobe, the setting's; at rest, where the clamp leaves it in place, any settles and grows past them
// (`temporalSettled.test.ts`); the neighbours it reads are in `temporalNeighbours.test.ts`. A hit's history is read where it holds this mirror alone, and is never weighed against a surface's history
// that holds none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { counted, near, stored } from './temporalImages.fixture.ts'

test('a near mirror’s hit’s history read at rest holds the setting’s images; in motion, from its surface, and a true mirror’s in motion, the short law', () => {
  // Roughness 0.02 and 0.01, the hit's history at the neighbourhood's centre, a still view's one texel: the setting's twelve, its
  // eleven images and this one.
  assert.equal(counted(0.02, 0.5, 0.9), 12)
  assert.equal(counted(0.01, 0.5, 0.9), 12)
  // In motion, every history read between texels: the short law, 2 + 10 · 0.02 / 0.05 = 6, and 4 at 0.01.
  near(counted(0.02, 0.5, 0.9, { moved: true }), 6, 'in motion')
  near(counted(0.01, 0.5, 0.9, { moved: true }), 4, 'in motion, roughness 0.01')
  for (const moved of [false, true]) {
    // Roughness 0.04, the surface's history at the centre, the hit's at 0.62, farther: 0.8 · (1 − 0.2) = 0.64 of the surface's, whose
    // count it carries; 0.5432 held to 0.536 (the hit's to 0.6), trusted at 0.75 · (1 − 0.0072 / 0.1) + 0.25 = 0.946: 11 · 0.946 + 1 =
    // 11.4 images, held to its short law, 2 + 10 · 0.04 / 0.05 = 10.
    near(counted(0.04, 0.62, 0.5, { moved }), 10, 'read from its surface')
  }
  // A true mirror: two in motion, though its hit's history matches; at rest, the clamp leaving it in place, settled: its eleven and this
  // one, on toward 96 (temporalSettled.test.ts).
  assert.equal(counted(0, 0.5, 0.9, { moved: true }), 2)
  assert.equal(counted(0, 0.5, 0.9), 12)
  // Roughness 0.05, the mirror's: the short law is the setting's. The roughness as a device holds it, the f32 nearest 0.05, which the
  // shader's constant is (a double's 0.05 lies under it and reads a hair short of the mirror's roughness: 11.99999986).
  assert.equal(counted(Math.fround(0.05), 0.5, 0.9, { moved: true, known: false }), 12)
})

test('a true mirror’s light is its hit’s: its surface’s history, though nearer the window’s centre, never stands for its hit’s, at rest or with the eye moving; a glossy lobe’s takes 0.8 of it', () => {
  for (const moved of [false, true]) {
    // The hit's 0.58 lies 0.08 from the centre, the surface's 0.52 or 0.46 nearer by more than 0.01: the true mirror's light the same.
    const mirror = (surface: number) => stored(0, 0.58, surface, { moved }).light[0]!
    near(mirror(0.52), mirror(0.46), `a true mirror, moved ${moved}`)
    const glossy = (surface: number) => stored(0.2, 0.58, surface, { moved }).light[0]!
    assert.ok(Math.abs(glossy(0.52) - glossy(0.46)) > 1e-3, `a glossy lobe, moved ${moved}`)
  }
})

test('a near mirror’s hit whose motion is not known — off the screen, behind something, on a moving mirror — keeps the short law in motion, settles at rest where the clamp leaves it in place, read where a still hit’s image would stand', () => {
  for (const moved of [false, true]) {
    const loads: number[][] = []
    // In motion the short law; at rest, settled: its eleven images and this one, on past the short law.
    near(counted(0.02, 0.5, 0.9, { moved, known: false, loads }), moved ? 6 : 12, 'the law')
    // Its hit read first, where its image stands: texel 16 alone at rest (a still view's texel, yet not known), its four in motion.
    assert.deepEqual(loads[0], [16, 10])
    assert.equal(loads.length, moved ? 8 : 2, `${loads}`)
  }
  // At rest, a history the clamp moves is no settled one: the hit's 0.9 held to 0.6, trusted at a quarter, 11 · 0.25 + 1 = 3.75, under
  // the short law's 6.
  near(counted(0.02, 0.9, 0.9, { known: false }), 3.75, 'clamped')
})

test('a near mirror’s hit followed on the screen is read where its image stood: its image less the shift its motion mirrored gives', () => {
  const loads: number[][] = []
  // Half a metre: four pixels further left, texel 12.
  assert.equal(counted(0.02, 0.5, 0.9, { shift: [0.5, 0, 0], loads }), 12)
  assert.deepEqual(loads[0], [12, 10])
})

test('the law reads the roughness the lobe is traced with, biased toward a mirror: the material’s 0.02 at a bias of 0.1 holds 2.416 images in motion, not the 6 of its own', () => {
  // 0.02 drawn toward a mirror as the rays are: 0.02 · 0.2² · (3 − 0.4) = 0.00208, its short law 2 + 10 · 0.00208 / 0.05. The last
  // filter's young law reads the same (bilateralYoung.test.ts).
  const traced = 0.02 * 0.2 ** 2 * (3 - 2 * 0.2)
  near(counted(0.02, 0.5, 0.9, { moved: true, bias: 0.1 }), 2 + (10 * traced) / 0.05, 'in motion')
  // At rest, the hit known and read at its one texel: the setting's, as without the bias.
  assert.equal(counted(0.02, 0.5, 0.9, { bias: 0.1 }), 12)
  // Past the bias the roughness is the material's: 0.2, the setting's twelve.
  assert.equal(counted(0.2, 0.5, 0.9, { moved: true, bias: 0.1 }), 12)
})

test('a history is read at rest from one texel, in motion from four, whatever the roughness: no read loads more', () => {
  const read = (rough: number, moved: boolean) => {
    const loads: number[][] = []
    counted(rough, 0.5, 0.9, { moved, loads })
    return loads.length
  }
  for (const rough of [0, 0.02, 0.05, 0.06, 0.2]) {
    assert.equal(read(rough, false), 2, `${rough} at rest`)
    assert.equal(read(rough, true), 8, `${rough} in motion`)
  }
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
  const most = (rough: number, still: boolean, block: number[]) =>
    shaderRun<{ temporalMostImages: (rough: number, still: boolean) => number }>(
      wgslModule(REFLECTION_TEMPORAL_WGSL),
      ['temporalMostImages'],
      { reflectionView: { denoise: [12, 1, 0.03, 10] }, reflectionBlock: () => block },
    ).temporalMostImages(rough, still)
  for (const still of [false, true]) {
    assert.equal(most(0, still, [2, 2]), 12, 'a block of 2 × 2 pixels')
    assert.equal(most(0.02, still, [2, 1]), 12, 'the checkerboard')
    assert.equal(most(0.4, still, [1, 1]), 12, 'a rough lobe')
  }
})
