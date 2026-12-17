// The seeding's ranges run on the processor (`seedWgsl.ts`, its twin `seed.ts`): a range's surplus
// passes to the next room, and none is lost; the shader places as its twin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { BLADE_COUNTERS, BLADE_NO_RECORD, bladeNearestWgsl, bladePlaceWgsl } from './seedWgsl.ts'
import { bladeOwnPlace, bladePlace } from './seed.ts'
import { variety, valuesAt } from './seed.fixture.ts'

test("a range's surplus passes to the next, 13 vertices to 9 then 5, and the shader places as its twin", () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  // Rooms of 2, 1 and 2 blades.
  uni.ranges.splice(0, 4, 0, 2, 3, 5)
  const run = (counters: number[]) =>
    shaderRun<{
      bladePlace(range: number, at: number): number
      bladeNearest(count: number): number
      bladeSpill(range: number): number
    }>(wgslModule(bladePlaceWgsl, bladeNearestWgsl), ['bladePlace', 'bladeNearest', 'bladeSpill'], {
      uni,
      counters,
    })
  const shader = new Array<number>(BLADE_COUNTERS).fill(0),
    twin = new Array<number>(BLADE_COUNTERS).fill(0)
  const placed: number[] = []
  // Four blades of range 0, then one of range 1 and one of range 2, each a workgroup of one: the
  // nearest's counted in its room (`bladeNearest`), the others at their range's next place.
  for (const range of [0, 0, 0, 0, 1, 2]) {
    const place = bladeOwnPlace(uni, twin, range)
    let ran: number
    if (range === 0) {
      const first = run(shader).bladeNearest(1)
      ran = first === BLADE_NO_RECORD ? run(shader).bladeSpill(0) : uni.ranges[0]! + first
    } else ran = run(shader).bladePlace(range, uni.ranges[range]! + shader[1 + range]!++)
    assert.equal(ran, place)
    placed.push(place)
  }
  assert.deepEqual(shader, twin)
  // Range 0 holds two; its next two pass to range 1, whose room takes one, the last to range 2;
  // range 1's own passes to range 2, which then has none left for its own.
  assert.deepEqual(placed, [0, 1, 2, 3, 4, BLADE_NO_RECORD])
})

test("the one-triangle range's surplus takes the farthest's room, the middle's, then the nearest's from its top, and the shader places as its twin", () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  // Rooms of 2 blades of one triangle, then 2, 1 and 2 blades, every blade asking one triangle.
  uni.ranges.splice(0, 4, 2, 4, 5, 7)
  const run = (counters: number[]) =>
    shaderRun<{ bladePlace(range: number, at: number): number }>(
      wgslModule(bladePlaceWgsl),
      ['bladePlace'],
      { uni, counters },
    )
  const shader = new Array<number>(BLADE_COUNTERS).fill(0),
    twin = new Array<number>(BLADE_COUNTERS).fill(0)
  const placed: number[] = []
  for (let n = 0; n < 8; n++) {
    // Range 3's room from record 0 (`bladeRangeBase`).
    const at = twin[4]!
    twin[4]!++
    shader[4]!++
    const place = bladePlace(uni, twin, 3, at)
    assert.equal(run(shader).bladePlace(3, at), place)
    placed.push(place)
  }
  assert.deepEqual(shader, twin)
  // Two in their own room, two in the farthest's, the middle's one, then the nearest's room from
  // its top down; none past it.
  assert.deepEqual(placed, [0, 1, 5, 6, 4, 3, 2, BLADE_NO_RECORD])
})

test("the middle range's surplus, every other room full, is drawn as one triangle rather than lost", () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  uni.ranges.splice(0, 4, 1, 3, 4, 6)
  // The nearest's room given, the farthest's full: a blade of range 1 past its room.
  const counters = [0, 0, 1, 2, 0, 0, 0, 2]
  assert.equal(bladePlace(uni, [...counters], 1, 4), 0)
  const shader = [...counters]
  const ran = shaderRun<{ bladePlace(range: number, at: number): number }>(
    wgslModule(bladePlaceWgsl),
    ['bladePlace'],
    { uni, counters: shader },
  ).bladePlace(1, 4)
  assert.equal(ran, 0)
})

test("the farthest range's surplus takes the middle range's room, then the nearest's from its top, and the shader places as its twin", () => {
  const uni = valuesAt(variety(), [40, 5, 40])
  // Rooms of 2, 1 and 2 blades, every blade asking the farthest.
  uni.ranges.splice(0, 4, 0, 2, 3, 5)
  const run = (counters: number[]) =>
    shaderRun<{ bladePlace(range: number, at: number): number }>(
      wgslModule(bladePlaceWgsl),
      ['bladePlace'],
      { uni, counters },
    )
  const shader = new Array<number>(BLADE_COUNTERS).fill(0),
    twin = new Array<number>(BLADE_COUNTERS).fill(0)
  const placed: number[] = []
  for (let n = 0; n < 6; n++) {
    const at = uni.ranges[2]! + twin[3]!
    twin[3]!++
    shader[3]!++
    const place = bladePlace(uni, twin, 2, at)
    assert.equal(run(shader).bladePlace(2, at), place)
    placed.push(place)
  }
  assert.deepEqual(shader, twin)
  // Two in their own room, then range 1's one, then the nearest's room from its top down, never
  // among its own blades, which its workgroups count in blocks from its base; none past it.
  assert.deepEqual(placed, [3, 4, 2, 1, 0, BLADE_NO_RECORD])
})
