// The blades the two passes draw at the most density (`seed.ts`): on a 4K screen, and an eye low over
// the ground looking along it, every blade still finds a record.
import test from 'node:test'
import assert from 'node:assert/strict'
import { type CheckedBlades } from '../grassOptions.ts'
import { BLADE_COUNTERS, BLADE_NO_RECORD, BLADE_NONE, BLADE_TILE } from './seedWgsl.ts'
import {
  bladeLeaf,
  bladeOwnPlace,
  bladeRange,
  BLADE_RECORDS_MOST,
  bladeLevelSeed,
  bladeSeedValues,
  bladeTileShown,
  ringSlot,
} from './seed.ts'
import { meadowAround, variety, SEED } from './seed.fixture.ts'

/**
 * The blades the two passes draw at the most density on a 4K screen (3840 × 2160 pixels), `high`
 * radians of view from top to bottom, the eye `lift` metres over a flat meadow looking along
 * `look`: the seeding's values, and the range each drawn blade asks, as the shader runs them — the
 * tiles shown, their leaves' blades and ranges.
 */
function drawnAt4K(
  blades: CheckedBlades,
  high: number,
  lift: number,
  look: [number, number, number],
) {
  const width = 3840,
    height = 2160,
    focal = height / 2 / Math.tan(high / 2)
  const f = look.map((v, _, a) => v / Math.hypot(...a)) as [number, number, number]
  const r = [f[2], 0, -f[0]].map((v, _, a) => v / Math.hypot(...a))
  const u = [r[1]! * f[2] - r[2]! * f[1], r[2]! * f[0] - r[0]! * f[2], r[0]! * f[1] - r[1]! * f[0]]
  const m = new Array<number>(16).fill(0)
  for (let c = 0; c < 3; c++) {
    m[4 * c] = ((2 * focal) / width) * r[c]!
    m[4 * c + 1] = ((2 * focal) / height) * u[c]!
    m[4 * c + 3] = f[c]!
  }
  m[14] = 0.1
  const eye: [number, number, number] = [5000.3, lift, 5000.7]
  const uni = bladeSeedValues(
    blades,
    1,
    SEED,
    {
      eye,
      lift,
      localToClip: m,
      forward: f,
      focal,
      near: 0.1,
      width,
      height,
      pyramid: false,
      albedo: false,
    },
    [0, 0],
  )!
  const ground = meadowAround(eye[0], eye[2]),
    none = () => false
  const own: number[] = []
  for (let k = -uni.fine; k < uni.rings; k++) {
    const [ox, oz] = uni.ringOrigin[ringSlot(uni, k)]!
    for (let j = 0; j < uni.tileSide ** 2; j++) {
      const fx = ox + (j % uni.tileSide) * BLADE_TILE,
        fz = oz + Math.floor(j / uni.tileSide) * BLADE_TILE
      if (!bladeTileShown(uni, ground, k, fx, fz, none)) continue
      for (let c = 0; c < BLADE_TILE * BLADE_TILE; c++) {
        const x = fx + (c % BLADE_TILE),
          z = fz + Math.floor(c / BLADE_TILE)
        if (!bladeLeaf(uni, x, z, k)) continue
        const s = bladeLevelSeed(uni, ground, x, z, k)
        if (s.kept) {
          const range = bladeRange(uni, s, none)
          if (range < BLADE_NONE) own.push(range)
        }
      }
    }
  }
  /** The blades drawn in each range, placed as `bladeCells` places them in `ranges`: none lost,
   *  none placed twice. */
  const drawn = (ranges: number[]) => {
    const at = { ...uni, ranges: ranges as typeof uni.ranges },
      counters = new Array<number>(BLADE_COUNTERS).fill(0),
      taken = new Set<number>(),
      placed = [0, 0, 0, 0]
    for (const range of own) {
      const place = bladeOwnPlace(at, counters, range)
      assert.notEqual(place, BLADE_NO_RECORD, 'a blade lost')
      assert.ok(!taken.has(place), `record ${place} twice`)
      taken.add(place)
      placed[place < ranges[0]! ? 3 : place < ranges[1]! ? 0 : place < ranges[2]! ? 1 : 2]!++
    }
    return placed
  }
  return { uni, own, drawn }
}

test('at the most density on a 4K screen, every blade the passes draw finds a record, bounded whatever the density', () => {
  // 60° high, 1.7 m over the ground looking a little down.
  const { uni, own, drawn } = drawnAt4K(
    variety({ density: 500_000 }),
    Math.PI / 3,
    1.7,
    [1, -0.08, 0.2],
  )
  const counted = [0, 1, 2, 3].map((r) => own.filter((range) => range === r).length)
  assert.ok(counted[0]! > 1 << 16, `${counted[0]} blades of 13 vertices`)
  // The rooms the rings give hold every range's own.
  assert.deepEqual(drawn(uni.ranges), counted)
  assert.ok(uni.ranges[3] <= uni.ditherEnd && uni.ditherEnd <= BLADE_RECORDS_MOST)
  // Rooms of 64 Ki, 128 Ki and 256 Ki blades, none of one triangle: the nearest range's surplus
  // is drawn with 9 vertices, the one-triangle range's with 5, none lost.
  const small = drawn([0, 1 << 16, 3 << 16, 7 << 16])
  assert.equal(small[0], 1 << 16)
  assert.equal(small[3], 0)
  assert.equal(small[0]! + small[1]! + small[2]!, own.length)
})

test('an eye low over the ground looking along it, a wide view, broad blades: every blade still finds a record', () => {
  // 90° high, 30 cm over the ground looking level, blades 5 to 10 cm wide: the nearest ring nearly
  // whole within the frustum, its blades kept by their width far off.
  const { uni, own, drawn } = drawnAt4K(
    variety({ density: 500_000 }, { width: [0.05, 0.1] }),
    Math.PI / 2,
    0.3,
    [1, 0, 0.2],
  )
  // More than the rings' cells, `(3π/4) across²`, which once sized the rooms and lost 4 % of them.
  assert.ok(own.length > (3 / 4) * uni.ranges[3], `${own.length} blades in ${uni.ranges[3]}`)
  const placed = drawn(uni.ranges)
  assert.equal(placed[0]! + placed[1]! + placed[2]! + placed[3]!, own.length)
})

test('the near rings on a 4K screen: the blades they add near the eye find their records', () => {
  // 60° high, 1.7 m over the ground looking a little down, the variety's own density.
  const { uni, own, drawn } = drawnAt4K(variety(), Math.PI / 3, 1.7, [1, -0.08, 0.2])
  assert.equal(uni.fine, 3)
  const counted = [0, 1, 2, 3].map((r) => own.filter((range) => range === r).length)
  assert.deepEqual(drawn(uni.ranges), counted)
})

test('short broad blades on a 4K screen, a wide view: the near rings’ blades all find a record', () => {
  // Blades 2 to 4 cm wide and 3 to 6 cm high: the near rings sow up to 64 times the density out to
  // the near zone's end; 90° then 1.8 radians high, 3 m over the ground looking a little down.
  for (const high of [Math.PI / 2, 1.8]) {
    const { uni, own, drawn } = drawnAt4K(
      variety({}, { width: [0.02, 0.04], height: [0.03, 0.06] }),
      high,
      3,
      [1, -0.3, 0.2],
    )
    assert.ok(uni.fine > 0)
    const placed = drawn(uni.ranges)
    assert.equal(placed[0]! + placed[1]! + placed[2]! + placed[3]!, own.length, `${high} rad`)
    assert.ok(uni.ditherEnd <= BLADE_RECORDS_MOST)
  }
})

test('short blades all drawn in the farthest ranges, a view wider than 2 radians: their surplus takes the nearer ranges’ room', () => {
  // Blades 3 to 6 cm high are under ten pixels from the eye's feet on: every one asks the farthest
  // range or the one-triangle range, which hold a quarter of the room together.
  const { uni, own, drawn } = drawnAt4K(
    variety({ nearCover: 0 }, { width: [0.02, 0.04], height: [0.03, 0.06] }),
    2.2,
    1.7,
    [1, -1.5, 0.2],
  )
  const short = own.filter((range) => range >= 2).length
  assert.ok(short > uni.ranges[3] - uni.ranges[2] + uni.ranges[0], `${short} short blades`)
  const placed = drawn(uni.ranges)
  assert.equal(placed[0]! + placed[1]! + placed[2]! + placed[3]!, own.length)
})

test('the nearest range takes no other range’s surplus: its blades keep their 13 vertices whatever order the workgroups place them in', () => {
  for (const [blades, high, lift, look] of [
    [
      variety({ nearCover: 0 }, { width: [0.02, 0.04], height: [0.03, 0.06] }),
      2.2,
      1.7,
      [1, -1.5, 0.2],
    ],
    [variety({}, { width: [0.02, 0.04], height: [0.03, 0.06] }), 1.8, 3, [1, -0.3, 0.2]],
    [variety(), Math.PI / 3, 1.7, [1, -0.08, 0.2]],
  ] as const) {
    const { uni, own } = drawnAt4K(blades as CheckedBlades, high, lift, [...look])
    const asked0 = own.filter((range) => range === 0).length
    assert.ok(asked0 <= uni.ranges[1] - uni.ranges[0], 'the nearest range’s own fit its room')
    // The blades placed in one order, then in the reverse, as two workgroups may interleave.
    for (const order of [own, [...own].reverse()]) {
      const counters = new Array<number>(BLADE_COUNTERS).fill(0)
      let lost = 0
      for (const range of order) {
        const place = bladeOwnPlace(uni, counters, range)
        if (place === BLADE_NO_RECORD) {
          lost++
          continue
        }
        // The nearest's own from its base, the same records whatever the order; a surplus never
        // among them.
        const own0 = place >= uni.ranges[0] && place < uni.ranges[0] + asked0
        if (range === 0) assert.ok(own0, 'a blade of 13 vertices moved')
        else assert.ok(!own0, 'a surplus among the nearest range’s own')
      }
      assert.equal(lost, 0, `${high} rad: blades lost`)
    }
  }
})
