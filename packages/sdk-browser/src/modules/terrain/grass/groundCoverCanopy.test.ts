// The cover as one canopy with the blades drawn over it (`groundCover.ts`): its colour the one they
// read at their root, following the world density, the weights grown at and its own share; a height
// layer shortens the blades, not the canopy, and sows no more of them.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { bladeLevelSeed, bladeSeedValues } from './blades/seed.ts'
import { leaves, SEED, variety, view } from './blades/seed.fixture.ts'
import {
  coverShade,
  coveredSurface,
  fineDepth,
  fineLit,
  coverValues,
  drawnShare,
  missingDepth,
  ringRadiusAt,
  viewCotangent,
} from './groundCover.ts'
import { near, bladeMean, meadowAround, FOCAL, DEFAULT_VALUES } from './groundCover.fixture.ts'

test('the cover is one canopy’s colour with the blades drawn over it, who read it at their root', () => {
  const thin = coverValues(variety({ density: 900 }, { tipColor: [0.3, 0.35, 0.1] }), 1)
  const kinds = [variety(), variety({ density: 900 }, { tipColor: [0.3, 0.35, 0.1] })]
  const laidOf = (w: number) => [
    { values: DEFAULT_VALUES, w },
    { values: thin, w },
  ]
  for (const w of [1, 0.5, 0.15])
    for (const d of [40, 80, 140]) {
      const ground = [0.3, 0.2, 0.1]
      const cot = viewCotangent(0.2)
      const seen = coveredSurface({ colour: ground, roughness: 0.9 }, laidOf(w), d, 0.2, FOCAL)
      // The blades' mean colour over the covered ground, each variety by its share of the depth:
      // the canopy not drawn shaded as the blades at `COVER_HEIGHT`, the fine grass by its own
      // depth (`fineLit`), the colour unshaded the blades' over the same ground.
      const parts = laidOf(w).map(({ values }) => {
        const missing = missingDepth(values, w, d, cot, FOCAL),
          fine = fineDepth(values, w)
        return { depth: missing + fine, missing, fine: fineLit(values, w, fine), values }
      })
      const depth = parts[0]!.depth + parts[1]!.depth
      const mean = [0, 1, 2].map(
        (k) =>
          kinds.reduce((sum, blades, v) => {
            const { missing, fine, values } = parts[v]!
            const shade = coverShade(values, w),
              shaded = bladeMean(blades, seen.colour, w)[k]!
            return sum + missing * shaded + (fine * shaded) / shade
          }, 0) / depth,
      )
      for (let k = 0; k < 3; k++)
        assert.ok(
          near(seen.colour[k], ground[k]! + (mean[k]! - ground[k]!) * seen.cover, 1e-12),
          `w ${w}, ${d} m: ${seen.colour} is the canopy's over itself`,
        )
    }
})

test('the cover follows the world density, the weights grown at and its own share', () => {
  const blades = variety({ allowedDensityRange: [0.2, 0.8] })
  const half = coverValues(blades, 0.5),
    whole = coverValues(blades, 1)
  // Half the blades drawn near the eye: the cover lays the other half.
  assert.ok(near(missingDepth(half, 0.8, 5, 1, FOCAL), whole.reach[0] * 0.4))
  assert.equal(missingDepth(whole, 0.8, 5, 1, FOCAL), 0, 'all drawn: nothing laid')
  assert.equal(missingDepth(whole, 0.1, 150, 1, FOCAL), 0, 'under the weights it grows at')
  assert.equal(missingDepth(whole, 0.2, 150, 1, FOCAL), 0, 'the least weight excluded, as sown')
  assert.ok(missingDepth(whole, 0.8, 150, 1, FOCAL) > 0, 'the most included')
  assert.equal(missingDepth(whole, 0.9, 150, 1, FOCAL), 0, 'over them')
  assert.equal(fineDepth(whole, 0.1), 0, 'no fine grass where it grows not')
  assert.ok(fineDepth(whole, 0.5) > 0, 'its fine grass where it grows')
  const fixed = coverValues(variety({ enableDensityScaling: false }), 0.5)
  assert.equal(fixed.grow[0], 1, 'a variety that does not scale draws all its blades')
  assert.equal(coverValues(variety({ groundCover: 0 }), 1).reach[0], whole.reach[0], 'the canopy')
  assert.equal(coverValues(variety({ groundCover: 0.5 }), 1).rings[2], 0.5, 'the fine grass')
})

test('a height layer shortens the blades, not the canopy: the cover lays what they no longer hold', () => {
  // The site's meadow: 0.3 to 0.8 m, 20 000 blades per 100 m², its lawn mown to a tenth.
  const values = coverValues(
    variety({ density: 20000 }, { height: [0.3, 0.8], heightLayer: 'rock' }),
    1,
  )
  const ground = { colour: [0.3, 0.2, 0.1], roughness: 0.9 }
  for (const focal of [FOCAL, 3 * FOCAL]) {
    const d0 = ringRadiusAt(values, focal)
    for (const facing of [0.05, 0.3, 0.9])
      for (const w of [1, 0.6, 0.2])
        for (const h of [1, 0.5, 0.1, 0]) {
          const cot = viewCotangent(facing),
            whole = values.reach[0] * cot * w
          const at = (d: number, tall: number) => {
            const drawn = values.reach[0] * cot * tall * drawnShare(values, w, d, focal)
            const { cover } = coveredSurface(ground, [{ values, w, h: tall }], d, facing, focal)
            return { drawn, cover, left: Math.exp(-drawn) * (1 - cover) }
          }
          for (const d of [
            2,
            5,
            20,
            d0 / 2,
            d0,
            2 * d0,
            values.reach[1],
            90,
            values.reach[2],
            150,
          ]) {
            const { drawn, left } = at(d, h)
            const missing = missingDepth(values, w, d, cot, focal, h)
            assert.ok(near(drawn + missing, whole, 1e-12), `h ${h}, ${d} m: ${drawn} + ${missing}`)
            // The ground the short blades and the cover leave seen is the uncut meadow's: a lawn
            // as closed as the grass it was mown from, at every distance.
            assert.ok(near(left, at(d, 1).left, 1e-12), `h ${h}, ${d} m, w ${w}: ${left}`)
          }
          for (const d of [d0 / 2, d0, 2 * d0, values.reach[1], values.reach[2]])
            assert.ok(near(at(d - 1e-6, h).left, at(d + 1e-6, h).left, 1e-5), `edge at ${d} m`)
        }
  }
  // At 5 m from an eye 1.7 m up, the lawn hides 93 % of the ground, the meadow's share — where
  // the cover laid the fine grass alone, 86 %.
  const facing = 1.7 / 5,
    cot = viewCotangent(facing)
  const lawn = coveredSurface(ground, [{ values, w: 1, h: 0.1 }], 5, facing, FOCAL).cover
  const drawn = values.reach[0] * cot * 0.1 * drawnShare(values, 1, 5, FOCAL)
  assert.ok(1 - Math.exp(-drawn) * (1 - lawn) > 0.93, `${lawn}`)
})

test('a height layer sows no more blades: the lawn draws as many as the meadow, none past it', () => {
  const blades = variety({}, { height: [0.3, 0.8], heightLayer: 'rock' })
  const eye: [number, number, number] = [50_000, 1.7, 50_000]
  const uni = bladeSeedValues(blades, 1, SEED, view(eye), [0, 0])!
  const count = (tall: number) => {
    const ground = meadowAround(eye[0], eye[2], tall)
    let kept = 0
    for (const [x, z, k] of leaves(uni)) if (bladeLevelSeed(uni, ground, x, z, k).kept) kept++
    return kept
  }
  const meadow = count(255)
  assert.ok(meadow > 0)
  for (const tall of [128, 26]) assert.ok(count(tall) <= meadow, `a weight of ${tall} 255ths`)
})
