// The ground under a meadow of blades (`groundCover.ts`): the cover's colour is the blades' mean
// colour over the covered ground, shaded at the layer's weight; the rings' share it completes is the
// one the seeding keeps in the view that draws it; the blades drawn and the cover make the whole
// canopy at every distance — no edge at the rings nor at the fade.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { bladeLeafArea, bladeOcclusion } from './blades/blade.ts'
import { bladeSeed, bladeSeedValues } from './blades/seed.ts'
import { leaves, SEED, variety, view } from './blades/seed.fixture.ts'
import {
  COVER_HEIGHT,
  coverColour,
  coverShade,
  coveredSurface,
  fineDepth,
  coverValues,
  drawnShare,
  fadeShare,
  missingDepth,
  ringRadiusAt,
  ringShare,
  viewCotangent,
} from './groundCover.ts'
import { near, bladeMean, meadowAround, FOCAL } from './groundCover.fixture.ts'

test('the cover is the colour the blades show on average over the ground, shaded at its weight', () => {
  for (const blades of [
    variety(),
    variety({ density: 8000 }, { dryness: 0.6, groundTint: 0.2, tipColor: [0.3, 0.4, 0.1] }),
  ]) {
    const [a, b] = coverColour(blades)
    const values = coverValues(blades, 1)
    for (const w of [1, 0.5, 0.1]) {
      assert.equal(
        coverShade(values, w),
        bladeOcclusion({ leafArea: bladeLeafArea(blades) }, COVER_HEIGHT, w),
      )
      for (const ground of [
        [0.2, 0.12, 0.05],
        [0.5, 0.45, 0.3],
      ]) {
        const blade = bladeMean(blades, ground, w)
        for (let k = 0; k < 3; k++)
          assert.ok(
            near((a[k]! + b * ground[k]!) * coverShade(values, w), blade[k]!, 1e-12),
            `w ${w}, ${k}: ${blade[k]}`,
          )
      }
    }
  }
})

test('the share of the blades the cover completes is the one the seeding keeps, rings and fade', () => {
  // The rings' first radius at 60 m on a small view: a sparse lattice, every leaf walked.
  const blades = variety({ density: 178, startCullDistance: 60, endCullDistance: 100 })
  const eye: [number, number, number] = [50_000, 1.7, 50_000]
  const uni = bladeSeedValues(blades, 1, SEED, view(eye), [0, 0])!
  const values = coverValues(blades, 1)
  const focal = view(eye).focal
  assert.equal(ringRadiusAt(values, focal), uni.d0)
  assert.ok(near(uni.d0, 60, 1), `d0 ${uni.d0}`)
  // The near rings (`nearCover`) sow more than the canopy nearer than the bins: none walked here.
  assert.equal(uni.fine, 0)
  const ground = meadowAround(eye[0], eye[2])
  const bins = [
    [12, 26],
    [34, 44],
    [44, 58],
    [64, 78],
    [78, 92],
  ]
  const counted = bins.map(() => 0)
  for (const [x, z, k] of leaves(uni)) {
    const s = bladeSeed(uni, ground, x, z, k)
    if (!s.kept) continue
    const b = bins.findIndex(([lo, hi]) => s.distance >= lo! && s.distance < hi!)
    if (b >= 0) counted[b]++
  }
  const perMetre = blades.density / 100,
    lift = 1.7
  bins.forEach(([lo, hi], b) => {
    // The blades the twin keeps over the bin: its share over each thin ring of ground.
    let expected = 0
    for (let d = lo!; d < hi!; d += 0.01) {
      const r0 = Math.sqrt(d * d - lift * lift),
        r1 = Math.sqrt((d + 0.01) ** 2 - lift * lift)
      expected += Math.PI * (r1 * r1 - r0 * r0) * perMetre * drawnShare(values, 1, d + 0.005, focal)
    }
    const spread = 4 * Math.sqrt(expected) + 0.01 * expected
    assert.ok(
      Math.abs(counted[b]! - expected) <= spread,
      `${lo}–${hi} m: ${counted[b]} blades kept, ${expected.toFixed(0)} expected`,
    )
  })
})

test('the rings the cover completes are the seeding’s in each view, whatever its focal length', () => {
  for (const blades of [variety(), variety({ density: 178 }), variety({ density: 40000 })]) {
    const values = coverValues(blades, 1)
    // A small view, a 1080-line one, a 4K one, a narrow zoom: each its own first radius.
    for (const focal of [200, 771, 1543, 9000]) {
      const uni = bladeSeedValues(blades, 1, SEED, view([0, 1.7, 0], undefined, focal), [0, 0])!
      assert.ok(near(ringRadiusAt(values, focal), uni.d0, 1e-9), `focal ${focal}: ${uni.d0}`)
    }
  }
})

test('with no fine grass the blades drawn and the cover make the whole canopy, bit for bit as before', () => {
  const values = coverValues(variety({ groundCover: 0 }), 1)
  for (const focal of [FOCAL, FOCAL / 2, 3 * FOCAL]) {
    const d0 = ringRadiusAt(values, focal)
    for (const facing of [0.05, 0.3, 0.9])
      for (const w of [1, 0.8, 0.6, 0.35, 0.2, 0.05]) {
        const cot = viewCotangent(facing)
        const whole = values.reach[0] * cot * w
        for (const d of [5, 20, d0 / 2, 30, 45, d0, 60, 80, 99.99, 100, 150]) {
          const drawn = values.reach[0] * cot * drawnShare(values, w, d, focal),
            missing = missingDepth(values, w, d, cot, focal)
          assert.ok(near(drawn + missing, whole, 1e-12), `${d} m, w ${w}: ${drawn} + ${missing}`)
          assert.equal(missing + fineDepth(values, w), missing, 'no fine grass: none added')
          // The ground still seen through the blades drawn, then through the cover, is the canopy's.
          const seen = coveredSurface(
            { colour: [0.3, 0.2, 0.1], roughness: 0.9 },
            [{ values, w }],
            d,
            facing,
            focal,
          )
          assert.equal(seen.cover, 1 - Math.exp(-missing), 'the cover of before, bit for bit')
          assert.ok(near(Math.exp(-drawn) * (1 - seen.cover), Math.exp(-whole), 1e-12), `${d} m`)
        }
      }
    // No edge: the share drawn is continuous across the rings and the fade.
    for (const d of [d0 / 2, d0, 2 * d0, values.reach[1], values.reach[2]])
      assert.ok(
        near(drawnShare(values, 1, d - 1e-6, focal), drawnShare(values, 1, d + 1e-6, focal), 1e-5),
        `edge at ${d} m`,
      )
    assert.equal(ringShare(d0 / 4, d0), 1)
    assert.ok(near(ringShare(d0, d0), 1 / 4) && near(ringShare(2 * d0, d0), 1 / 16))
  }
  assert.equal(fadeShare(values.reach[2], values.reach[1], values.reach[2]), 1)
  assert.equal(drawnShare(values, 1, 100, FOCAL), 0, 'none drawn past the end: all covered')
})

test('the fine grass hides its share of the ground under the blades at every distance, no edge', () => {
  for (const fine of [0.85, 0.5, 1]) {
    const values = coverValues(variety({ groundCover: fine }), 1)
    assert.equal(values.rings[2], fine)
    for (const focal of [FOCAL, 3 * FOCAL]) {
      const d0 = ringRadiusAt(values, focal)
      for (const facing of [0.05, 0.3, 0.9])
        for (const w of [1, 0.6, 0.2]) {
          const cot = viewCotangent(facing)
          const coverAt = (d: number) =>
            coveredSurface(
              { colour: [0.3, 0.2, 0.1], roughness: 0.9 },
              [{ values, w }],
              d,
              facing,
              focal,
            ).cover
          for (const d of [5, 20, d0 / 2, 30, 45, d0, 60, 80, 99.99, 100, 150]) {
            const missing = missingDepth(values, w, d, cot, focal)
            const expected = 1 - Math.max(1 - fine * w, 1e-6) * Math.exp(-missing)
            assert.ok(near(coverAt(d), expected, 1e-12), `${fine}, ${d} m, w ${w}: ${coverAt(d)}`)
          }
          // Near the eye, every blade drawn: the fine grass's share of the layer alone.
          assert.ok(near(coverAt(5), Math.min(fine * w, 1 - 1e-6), 1e-12), `near the eye, w ${w}`)
          // No edge at the rings nor at the fade.
          for (const d of [d0 / 2, d0, 2 * d0, values.reach[1], values.reach[2]])
            assert.ok(near(coverAt(d - 1e-6), coverAt(d + 1e-6), 1e-5), `edge at ${d} m`)
          // Past the end, no blade drawn: the fine grass and the whole canopy over it.
          const whole = values.reach[0] * cot * w
          assert.ok(near(coverAt(150), 1 - Math.max(1 - fine * w, 1e-6) * Math.exp(-whole), 1e-12))
        }
    }
  }
  assert.equal(variety().groundCover, 0.85, 'the default')
})
