// The near blades coming and going (`seedWgsl.ts`, its twin `seed.ts`): a near blade near its
// level's share (`BladeSeed.fade` above 0) is placed in a range of its own, drawn with a coverage cut by
// the blue noise (`bladeWgsl.ts`), its tint's top byte that coverage and its colour's fade; every
// other blade keeps its range and its record to the bit. The programs stay valid WGSL.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { functionsOf } from '../../../../materials/texture/shaderRule.fixture.ts'
import {
  BLADE_ARGS_WGSL,
  BLADE_ARGS_WORDS,
  BLADE_COUNTERS,
  BLADE_DITHER_COUNTER,
  BLADE_DITHER_RANGE,
  BLADE_LOD_VERTICES,
  BLADE_NEAR_TAKEN,
  BLADE_NO_RECORD,
  BLADE_SEED_WGSL,
  BLADE_TOP_RANGE,
  bladeDitherPlaceWgsl,
  bladeNearestWgsl,
  bladeSpillWgsl,
  bladeDrawArgsOffset,
} from './seedWgsl.ts'
import { BLADE_DRAW_WGSL } from './bladeWgsl.ts'
import {
  bladeDitherPlace,
  bladeDithers,
  bladeLeaf,
  bladeLevelSeed,
  bladeNearest,
  bladeOwnPlace,
  bladeSeedValues,
  bladeSpill,
  bladeTint,
  ringRadius,
  type BladeSeed,
  type BladeSeedValues,
} from './seed.ts'
import { smoothstepBetween } from './seedTwin.ts'
import { assertNagaValid } from '../../../../../../../tests/kit/assert/naga.ts'
import { meadowAround, SEED, valuesAt, variety, view } from './seed.fixture.ts'

const EYE: [number, number, number] = [500.3, 1.7, 500.6]

/** Every blade within `reach` of the eye `eye`, with its level. */
function near(uni: BladeSeedValues, reach: number, eye = EYE) {
  const ground = meadowAround(eye[0], eye[2]),
    out: { s: BladeSeed; k: number }[] = []
  for (let k = -uni.fine; k <= 0; k++) {
    const size = uni.cell * 2 ** k,
      half = Math.min(reach, k < 0 ? ringRadius(uni, k) : reach) + 2 * size
    for (let z = Math.floor((eye[2] - half) / size); z <= Math.floor((eye[2] + half) / size); z++)
      for (let x = Math.floor((eye[0] - half) / size); x <= Math.floor((eye[0] + half) / size); x++)
        if (bladeLeaf(uni, x, z, k)) {
          const s = bladeLevelSeed(uni, ground, x, z, k)
          if (s.kept && s.distance < reach) out.push({ s, k })
        }
  }
  return out
}

const NO_SURFACES = { depth: () => 0, albedo: () => [0, 0, 0] }

test('a near blade coming in is dithered by its share alone, its coverage and its colour’s fade in its tint; the full ones and the variety’s own are not', () => {
  // The thinning to the end starts within the near zone, as a setting may: the coverage is the
  // near share's alone, the thinning joins the colour apart.
  for (const fields of [{}, { startCullDistance: 0.5, endCullDistance: 8 }]) {
    const uni = bladeSeedValues(
      variety(fields),
      1,
      SEED,
      view(EYE, [1, -0.2, 0.3], 600, { lift: EYE[1] }),
      [0, 0],
    )!
    assert.ok(uni.fine > 0)
    let dithered = 0,
      full = 0,
      faded = 0
    for (const { s, k } of near(uni, uni.nearEnd)) {
      const dithers = bladeDithers(s)
      assert.equal(dithers, s.fade > 0, `a blade of level ${k} of fade ${s.fade}`)
      if (k === 0) assert.equal(s.fade, 0, 'a blade of the variety’s own never fades in near')
      const top = bladeTint(uni, s, NO_SURFACES) >>> 24
      const thinned = smoothstepBetween(uni.start, uni.end, s.distance)
      if (dithers) {
        // The share not yet drawn in the high four bits, the colour's fade in the low four.
        assert.equal(top >> 4, Math.trunc(Math.min(s.fade, 1) * 15 + 0.5))
        assert.equal(top & 15, Math.trunc(thinned * 15 + 0.5))
        if ((top & 15) > 0) faded++
        dithered++
      } else {
        assert.equal(top, Math.trunc(thinned * 255 + 0.5), 'the record as before')
        full++
      }
    }
    assert.ok(dithered > 100 && full > 100, `${dithered} dithered, ${full} full`)
    if (uni.start < uni.nearEnd) assert.ok(faded > 0, 'the thinning joins their colour too')
  }
})

test('the dithered range takes the dithered blades from its base; past its room, alone in the blade’s own range', () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  // No room of one triangle, rooms of 2, 1 and 2 blades, then 2 for the dithered ones.
  uni.ranges.splice(0, 4, 0, 2, 3, 5)
  uni.ditherEnd = 7
  const run = (counters: number[]) =>
    shaderRun<{ bladeDitherPlace(range: number, at: number): number }>(
      wgslModule(bladeDitherPlaceWgsl),
      ['bladeDitherPlace'],
      { uni, counters },
    )
  const shader = new Array<number>(BLADE_COUNTERS).fill(0),
    twin = new Array<number>(BLADE_COUNTERS).fill(0)
  const placed: number[] = []
  for (const range of [0, 2, 0, 1]) {
    // Each a workgroup's block of one in the dithered range's counter, from `ranges[3]`.
    const at = uni.ranges[3] + twin[BLADE_DITHER_COUNTER]!++
    shader[BLADE_DITHER_COUNTER]!++
    const place = bladeDitherPlace(uni, twin, range, at)
    assert.equal(run(shader).bladeDitherPlace(range, at), place)
    placed.push(place)
  }
  assert.deepEqual(shader, twin)
  // Two in the dithered room, then range 0's own room — counted as its own blades are —, then
  // range 1's.
  assert.deepEqual(placed, [5, 6, 0, 2])
  assert.deepEqual(twin, [0, 1, 1, 0, 0, 4, 0, 1])
  // Every room full: none.
  assert.equal(bladeDitherPlace(uni, [0, 2, 1, 2, 0, 2, 0, 2], 0, 7), BLADE_NO_RECORD)
  // The workgroups take the dithered range's places in blocks, as the other ranges': no atomic a
  // blade.
  const cells = functionsOf(String(BLADE_SEED_WGSL), ['bladeCells'])
  assert.match(cells, new RegExp(`rangeCount\\[select\\(range,${BLADE_DITHER_RANGE}u,dither\\)\\]`))
  assert.doesNotMatch(
    String(BLADE_SEED_WGSL),
    new RegExp(`counters\\[${BLADE_DITHER_COUNTER}\\],1u`),
  )
})

test('the nearest range’s room, counted either way: a surplus from its top and its own blades from its base never write one record', () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  uni.ranges.splice(0, 4, 0, 2, 3, 5)
  uni.ditherEnd = 5
  const run = (counters: number[]) =>
    shaderRun<{ bladeNearest(count: number): number; bladeSpill(range: number): number }>(
      wgslModule(bladeNearestWgsl, bladeSpillWgsl),
      ['bladeNearest', 'bladeSpill'],
      { uni, counters },
    )
  const shader = new Array<number>(BLADE_COUNTERS).fill(0),
    twin = new Array<number>(BLADE_COUNTERS).fill(0)
  const taken = new Set<number>()
  // The middle and the farthest full, then their surplus in the nearest's room from its top, then
  // the nearest's own: past the room, a surplus where none is left — never a record twice.
  for (const range of [1, 2, 2, 2, 2, 0, 0]) {
    let place: number
    if (range === 0) {
      const first = bladeNearest(uni, twin, 1)
      assert.equal(run(shader).bladeNearest(1), first)
      place = first === BLADE_NO_RECORD ? bladeSpill(uni, twin, 0) : uni.ranges[0]! + first
      if (first === BLADE_NO_RECORD) assert.equal(run(shader).bladeSpill(0), place)
    } else {
      place = bladeOwnPlace(uni, twin, range)
      const at = uni.ranges[range]! + shader[1 + range]!++
      const ran = at < uni.ranges[range + 1]! ? at : run(shader).bladeSpill(range)
      assert.equal(ran, place)
    }
    if (place !== BLADE_NO_RECORD) {
      assert.ok(!taken.has(place), `record ${place} twice`)
      taken.add(place)
    }
  }
  assert.deepEqual(shader, twin)
  assert.deepEqual([...taken].sort(), [0, 1, 2, 3, 4])
})

test('a block the nearest range’s room refuses takes none of its places: a smaller one after it takes what is left', () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  // The nearest range's room of 4 blades.
  uni.ranges.splice(0, 4, 0, 4, 5, 6)
  const run = (counters: number[]) =>
    shaderRun<{ bladeNearest(count: number): number }>(
      wgslModule(bladeNearestWgsl),
      ['bladeNearest'],
      { uni, counters },
    )
  const shader = new Array<number>(BLADE_COUNTERS).fill(0),
    twin = new Array<number>(BLADE_COUNTERS).fill(0)
  const place = (count: number) => {
    const first = bladeNearest(uni, twin, count)
    assert.equal(run(shader).bladeNearest(count), first)
    return first
  }
  assert.equal(place(2), 0)
  // A block of 3 where 2 are left: refused, none of its places counted.
  assert.equal(place(3), BLADE_NO_RECORD)
  assert.equal(twin[BLADE_NEAR_TAKEN], 2)
  // A block of 2 after it: the two places left.
  assert.equal(place(2), 2)
  assert.equal(place(1), BLADE_NO_RECORD)
  assert.deepEqual(shader, twin)
  assert.equal(twin[BLADE_NEAR_TAKEN], 4)
})

test('the dithered room: the near rings’ own, which holds every blade coming or going, every way about the eye, whatever the height and the focal length', () => {
  for (const blades of [{}, { height: [0.3, 0.9] }])
    for (const focal of [300, 600, 1500, 4000])
      for (const lift of [0.3, 1, 1.7, 3]) {
        const eye: [number, number, number] = [500.3, lift, 500.6]
        const uni = bladeSeedValues(
          variety({}, blades),
          1,
          SEED,
          view(eye, [1, -0.2, 0.3], focal, { lift }),
          [0, 0],
        )!
        // The rings' own records, eight times the one-triangle range's room, then the near rings'.
        const nearRoom = uni.ranges[3] - 8 * uni.ranges[0]
        assert.equal(uni.ditherEnd - uni.ranges[3], nearRoom)
        if (uni.fine === 0) continue
        const dithered = near(uni, uni.nearEnd, eye).filter(({ s }) => bladeDithers(s)).length
        assert.ok(
          dithered <= uni.ditherEnd - uni.ranges[3],
          `${focal} focal, ${lift} m: ${dithered} dithered in ${uni.ditherEnd - uni.ranges[3]}`,
        )
      }
  const high = bladeSeedValues(
    variety(),
    1,
    SEED,
    view([500, 40, 500], [1, -0.2, 0.3], 600, { lift: 40 }),
    [0, 0],
  )!
  assert.equal(high.fine, 0)
  assert.equal(high.ditherEnd, high.ranges[3])
})

test('the draws: the one-triangle range of 3 vertices from record 0, the dithered of 13, each no more than its room', () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  // A room of one triangle, rooms of 2, 1 and 2 blades, then 2 dithered.
  uni.ranges.splice(0, 4, 1, 3, 4, 6)
  uni.ditherEnd = 8
  const args = new Array<number>(BLADE_ARGS_WORDS).fill(0)
  const run = shaderRun<{ bladeDrawArgs(): void }>(BLADE_ARGS_WGSL, ['bladeDrawArgs'], {
    uni,
    counters: [0, 2, 1, 9, 5, 9, 0, 2],
    args,
  })
  run.bladeDrawArgs()
  const at = (r: number) => bladeDrawArgsOffset(r) / 4
  assert.deepEqual(args.slice(at(0), at(0) + 4), [BLADE_LOD_VERTICES[0], 2, 0, 0])
  assert.deepEqual(args.slice(at(1), at(1) + 4), [BLADE_LOD_VERTICES[1], 1, 0, 0])
  assert.deepEqual(args.slice(at(2), at(2) + 4), [BLADE_LOD_VERTICES[2], 2, 0, 0])
  assert.deepEqual(args.slice(at(3), at(3) + 4), [3, 1, 0, 0])
  assert.deepEqual(args.slice(at(BLADE_DITHER_RANGE), at(BLADE_DITHER_RANGE) + 4), [13, 2, 0, 0])
  // The sixth: none of the surplus in the nearest's room, its own blades filling it.
  assert.deepEqual(args.slice(at(BLADE_TOP_RANGE), at(BLADE_TOP_RANGE) + 4), [13, 0, 0, 0])
  // Then the tufts' cards (`bladeTuft.test.ts`).
  assert.equal(BLADE_ARGS_WORDS, 3 + 4 * 7)
})

test('the seeding, its arguments and the raster are valid WGSL (naga, where installed)', (t) =>
  assertNagaValid(t, { seed: BLADE_SEED_WGSL, args: BLADE_ARGS_WGSL, draw: BLADE_DRAW_WGSL }))
