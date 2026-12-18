// The tufts in the seeding's ranges (`seedWgsl.ts`, its twin `seed.ts`): with tufts, a blade under a
// few pixels goes to a tuft by its own share, one in four drawn as a card, so the coverage stays; a
// near blade never does; the one-triangle room holds the cards alone, sized for the blades it stands for.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import {
  BLADE_ARGS_WGSL,
  BLADE_ARGS_WORDS,
  BLADE_CARD_PIXELS,
  BLADE_CARD_RANGE,
  BLADE_CARD_VERTICES,
  BLADE_CARDS,
  BLADE_NO_RECORD,
  BLADE_NONE,
  BLADE_TUFT,
  bladeDrawArgsOffset,
  bladePlaceWgsl,
  bladeRangeWgsl,
} from './seedWgsl.ts'
import {
  BLADE_RECORDS_MOST,
  BLADE_ROOM_STEP,
  bladePlace,
  bladeRange,
  type BladeSeed,
} from './seed.ts'
import { valuesAt, variety } from './seed.fixture.ts'

/** A blade 10 m ahead of an eye 1.7 m up, `tall` pixels high, its shares `card` and `tuft`. */
const seedAt = (tall: number, card: number, tuft: number): BladeSeed => ({
  kept: true,
  root: [10, 0, 0],
  height: tall / 20,
  width: 0.05,
  distance: 10,
  widen: 0,
  packed: 64 << 8,
  fade: 0,
  normal: [0, 1, 0],
  weight: 1,
  lod: 0.5,
  card,
  tuft,
})

test('with tufts, a blade under a few pixels goes to one by its own share, one in four a card: its coverage its own, none of one triangle', () => {
  const tufted = valuesAt(variety({ tuftCards: true }), [0, 1.7, 0], {}, [1, 0, 0], 200)
  const plain = valuesAt(variety(), [0, 1.7, 0], {}, [1, 0, 0], 200)
  assert.ok(tufted.flags & BLADE_CARDS)
  assert.equal(plain.flags & BLADE_CARDS, 0, 'off by default')
  const none = () => false
  const shares = Array.from({ length: 200 }, (_, k) => (k + 0.5) / 200)
  for (const tall of [3, 4, 5, 6, 7, 7.9, 8.1, 12]) {
    let cards = 0,
      blades = 0
    for (const card of shares)
      for (const tuft of [0.1, 0.3, 0.6, 0.9]) {
        const range = bladeRange(tufted, seedAt(tall, card, tuft), none)
        if (range === 3) cards++
        else if (range !== BLADE_NONE) blades++
      }
    const gone = Math.min(Math.max((BLADE_CARD_PIXELS[0] - tall) / 4, 0), 1)
    const all = shares.length * 4
    // Of the blades gone, a quarter drawn as cards of four: the coverage the same.
    assert.ok(Math.abs(cards / all - gone / BLADE_TUFT) < 0.01, `${tall} px: ${cards} cards`)
    assert.ok(Math.abs(blades / all - (1 - gone)) < 0.01, `${tall} px: ${blades} blades`)
    // Without tufts the same blades are all drawn, those under the band as one triangle.
    for (const card of shares)
      assert.notEqual(bladeRange(plain, seedAt(tall, card, 0.6), none), BLADE_NONE)
  }
  // With tufts the blades not gone are never of one triangle: the room is the cards'.
  for (const card of shares) assert.notEqual(bladeRange(tufted, seedAt(4.5, card, 0.9), none), 3)
})

test('with tufts, a near blade coming or going never goes to one: the fifth range draws it alone, its coverage its own', () => {
  const tufted = valuesAt(variety({ tuftCards: true }), [0, 1.7, 0], {}, [1, 0, 0], 200)
  const none = () => false
  const shader = shaderRun<{ bladeRange(s: BladeSeed, inside: boolean): number }>(
    wgslModule(bladeRangeWgsl),
    ['bladeRange'],
    { uni: { ...tufted, localToClip: new Mat(tufted.localToClip) }, hiddenByPyramid: none },
  )
  const shares = Array.from({ length: 50 }, (_, k) => (k + 0.5) / 50)
  for (const tall of [3, 5, 7])
    for (const card of shares)
      for (const tuft of [0.1, 0.6]) {
        const fading = { ...seedAt(tall, card, tuft), fade: 0.4 }
        const range = bladeRange(tufted, fading, none)
        assert.equal(range, 2, `${tall} px, ${card}: drawn as a blade`)
        assert.equal(shader.bladeRange(fading, false), range)
        // The same blade settled goes to its tuft by its share as before.
        const settled = seedAt(tall, card, tuft)
        assert.equal(shader.bladeRange(settled, false), bladeRange(tufted, settled, none))
      }
})

test('with tufts, the one-triangle room is drawn as cards alone, and no other range’s surplus takes it', () => {
  const uni = valuesAt(variety({ tuftCards: true }), [40, 5, 40])
  uni.ranges.splice(0, 4, 2, 4, 5, 7)
  uni.ditherEnd = 7
  const args = new Array<number>(BLADE_ARGS_WORDS).fill(0)
  shaderRun<{ bladeDrawArgs(): void }>(BLADE_ARGS_WGSL, ['bladeDrawArgs'], {
    uni,
    counters: [0, 0, 0, 0, 5, 0, 0, 0],
    args,
  }).bladeDrawArgs()
  const at = (r: number) => bladeDrawArgsOffset(r) / 4
  assert.deepEqual(args.slice(at(3), at(3) + 4), [3, 0, 0, 0], 'no blade of one triangle')
  assert.deepEqual(
    args.slice(at(BLADE_CARD_RANGE), at(BLADE_CARD_RANGE) + 4),
    [BLADE_CARD_VERTICES, 2, 0, 0],
    'the cards, no more than the room',
  )
  // The farthest range full and the nearest's room given: its surplus is lost, never a card.
  const counters = [0, 0, 1, 2, 0, 0, 0, 2]
  assert.equal(bladePlace(uni, [...counters], 2, 7), BLADE_NO_RECORD)
  const shader = [...counters]
  const ran = shaderRun<{ bladePlace(range: number, at: number): number }>(
    wgslModule(bladePlaceWgsl),
    ['bladePlace'],
    { uni, counters: shader },
  ).bladePlace(2, 7)
  assert.equal(ran, BLADE_NO_RECORD)
  // A card past its room is lost, never drawn as one blade in a blade's room, nor taking one's place.
  const full = [0, 0, 1, 2, 3, 0, 0, 0]
  const twin = [...full]
  assert.equal(bladePlace(uni, twin, 3, 2), BLADE_NO_RECORD)
  assert.deepEqual(twin, full, 'no counter of the blades’ rooms moved')
  const ranCounters = [...full]
  assert.equal(
    shaderRun<{ bladePlace(range: number, at: number): number }>(
      wgslModule(bladePlaceWgsl),
      ['bladePlace'],
      { uni, counters: ranCounters },
    ).bladePlace(3, 2),
    BLADE_NO_RECORD,
  )
  assert.deepEqual(ranCounters, full)
  // Without tufts, the cards' draw draws none.
  const plain = valuesAt(variety(), [40, 5, 40])
  plain.ranges.splice(0, 4, 2, 4, 5, 7)
  plain.ditherEnd = 7
  shaderRun<{ bladeDrawArgs(): void }>(BLADE_ARGS_WGSL, ['bladeDrawArgs'], {
    uni: plain,
    counters: [0, 0, 0, 0, 5, 0, 0, 0],
    args,
  }).bladeDrawArgs()
  assert.deepEqual(args.slice(at(3), at(3) + 4), [3, 2, 0, 0])
  assert.deepEqual(args.slice(at(BLADE_CARD_RANGE), at(BLADE_CARD_RANGE) + 4), [6, 0, 0, 0])
})

test('with tufts, the one-triangle room holds a card for every four blades the rooms are made for; the blades’ rooms as without', () => {
  for (const eye of [
    [40, 5, 40],
    [0, 1.7, 0],
    [10, 0.3, -20],
  ] as [number, number, number][]) {
    const tufted = valuesAt(variety({ tuftCards: true }), eye)
    const plain = valuesAt(variety(), eye)
    const r = tufted.ranges,
      p = plain.ranges
    // The rings' and the near rings' blades, every room of the plain variety's.
    assert.ok(BLADE_TUFT * r[0] >= p[3], `${r[0]} cards for ${p[3]} blades`)
    assert.ok(r[0] > p[0], 'more than the one-triangle range’s eighth')
    assert.equal(r[0] % BLADE_ROOM_STEP, 0)
    for (let k = 0; k < 3; k++) assert.equal(r[k + 1]! - r[k]!, p[k + 1]! - p[k]!, `room ${k}`)
    assert.equal(tufted.ditherEnd - r[3], plain.ditherEnd - p[3])
    assert.ok(tufted.ditherEnd <= BLADE_RECORDS_MOST)
  }
})
