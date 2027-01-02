// A placement's two records, word for word: against the numbers of a plain placement, then against the
// formulas spelled out with arrays over placements of every kind, specials among them.

import test from 'node:test'
import assert from 'node:assert/strict'
import { boxTransform } from '../../../../math/src/geometry/box.ts'
import { inverse3 } from '../../../../math/src/matrix/matrix3.ts'
import { applyMatrix3Vector3, length3 } from '../../../../math/src/vector/vector.ts'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { OBJECT_BOUNDS_STRIDE, OBJECT_DATA_STRIDE, UNIQUE_BRICK } from './layout.ts'
import {
  objectWorldBox,
  recordWords,
  writeObjectRecord,
  type ObjectSource,
} from './objectRecords.ts'
import { maxOf, spliceAll } from '../../../../math/src/sequence/lists.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

const CM = 100
const BOUNDS = OBJECT_BOUNDS_STRIDE * 4
const DATA = OBJECT_DATA_STRIDE * 4
/** What a word no write reaches keeps. */
const UNTOUCHED = 0xdeadbeef

const fieldOf = (
  min: readonly number[],
  max: readonly number[],
  mostlyTwoSided = false,
  bricks: readonly number[] = [8, 16, 4],
) =>
  ({
    min,
    max,
    mostlyTwoSided,
    mips: [{ indirectionSize: bricks }],
  }) as unknown as MeshField

/** Record `index` of two records written over untouched words, as floats, and as the words themselves. */
function written(source: ObjectSource, share: number, index = 0) {
  const bounds = recordWords(new ArrayBuffer((index + 2) * BOUNDS * 4))
  const data = recordWords(new ArrayBuffer((index + 2) * DATA * 4))
  bounds.u32.fill(UNTOUCHED)
  data.u32.fill(UNTOUCHED)
  writeObjectRecord(bounds, data, index, source, share)
  return { bounds, data }
}

const near = (actual: number, expected: number) =>
  assert.equal(actual, Math.fround(expected), `${actual} and ${expected}`)

test('a plain placement: the words its centre, volume and draw distance make', () => {
  const world = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 20, 30, 1]
  const field = fieldOf([-1, -2, -0.5], [1, 2, 0.5], true)
  const source = { world, field, asset: 7, instance: 9, flags: 5, drawDistance: { min: 2, max: 4 } }
  const { bounds, data } = written(source, 0.5)
  assert.deepEqual(
    [...bounds.f32.subarray(0, 3)],
    [1000, 2000, 3000],
    'the high part of the centre',
  )
  assert.deepEqual([...bounds.f32.subarray(4, 7)], [0, 0, 0], 'nothing left for the low part')
  near(bounds.f32[7], Math.hypot(100, 200, 50))
  assert.deepEqual([...bounds.f32.subarray(8, 11)], [100, 200, 50], 'the half-extent')
  assert.equal(bounds.u32[11], 5)
  assert.deepEqual([...data.f32.subarray(0, 3)], [1000, 2000, 3000])
  // The largest half-extent is 2: the volume is its box at half its size, and the world in centimetres.
  const towards = [...data.f32.subarray(4, 16)]
  assert.deepEqual(
    towards.map((v) => (v === 0 ? 0 : v)),
    [0.005, 0, 0, 0, 0, 0.005, 0, 0, 0, 0, 0.005, 0].map(Math.fround),
  )
  assert.deepEqual([...data.f32.subarray(16, 19)], [0.5, 1, 0.25], 'the volume extent')
  near(
    data.f32[19],
    -length3(0.5 ** 2 / (8 * UNIQUE_BRICK), 0.5 / (16 * UNIQUE_BRICK), 0.125 / (4 * UNIQUE_BRICK)),
  )
  assert.deepEqual(
    [...data.f32.subarray(20, 23)],
    [40000, 160000, 0],
    'the squares of the distances',
  )
  assert.equal(data.u32[23], 9)
  assert.deepEqual([...data.f32.subarray(24, 36)], [200, 0, 0, 0, 0, 200, 0, 0, 0, 0, 200, 0])
  assert.deepEqual([...data.f32.subarray(36, 39)], [200, 200, 200], 'the scale on each axis')
  assert.equal(data.u32[39], 7)
})

test('no draw distance, or one with no farthest end, culls nothing far', () => {
  const world = Array.from(IDENTITY_MATRIX4)
  const field = fieldOf([-1, -1, -1], [1, 1, 1])
  const source = { world, field, asset: 0, instance: 0, flags: 0 }
  assert.deepEqual([...written(source, 0).data.f32.subarray(20, 22)], [0, Infinity])
  const nearest = { ...source, drawDistance: { min: 3, max: 0 } }
  assert.deepEqual([...written(nearest, 0).data.f32.subarray(20, 22)], [90000, Infinity])
})

/** `m · v`, `m` by column. */
const apply3 = (m: readonly number[], v: readonly number[]) =>
  applyMatrix3Vector3([0, 0, 0], m, v[0], v[1], v[2])

/** The two records of `source` from their formulas, with arrays: floats as doubles, by word; `undefined`
 *  for the words left alone. */
function spelled(source: ObjectSource, share: number) {
  const { world, field } = source
  const box = new Float64Array(6)
  boxTransform(box, 0, [...field.min, ...field.max], 0, world)
  for (let k = 0; k < 6; k++) box[k] *= CM
  const centre = [0, 1, 2].map((k) => 0.5 * (box[k] + box[3 + k]))
  const extent = [0, 1, 2].map((k) => 0.5 * (box[3 + k] - box[k]))
  const high = centre.map((c) => Math.fround(c))
  const low = centre.map((c, k) => Math.fround(c - high[k]))
  const volume = [0, 1, 2].map((k) => 0.5 * (field.min[k] + field.max[k]))
  const half = [0, 1, 2].map((k) => 0.5 * (field.max[k] - field.min[k]))
  const toVolume = 1 / maxOf(half)
  const linear = [0, 1, 2, 4, 5, 6, 8, 9, 10].map((k) => world[k] * CM)
  const relative = [0, 1, 2].map((k) => world[12 + k] * CM - high[k])
  const inverse = inverse3(linear)
  const shift = apply3(inverse, relative)
  const back = apply3(linear, volume).map((v, k) => v + relative[k])
  const scaled = half.map((h) => h * toVolume)
  const bricks = field.mips[0].indirectionSize
  const size = length3(
    // Never none: its sign marks a mesh mostly two-sided.
    ...(scaled.map((e, k) => (Math.max(share, 1e-12) * e) / (bricks[k] * UNIQUE_BRICK)) as [
      number,
      number,
      number,
    ]),
  )
  const draw = source.drawDistance
  return {
    bounds: [...high, undefined, ...low, length3(extent[0], extent[1], extent[2]), ...extent],
    data: [
      ...high,
      undefined,
      ...[0, 1, 2].flatMap((row) => [
        toVolume * inverse[row],
        toVolume * inverse[3 + row],
        toVolume * inverse[6 + row],
        -toVolume * (shift[row] + volume[row]),
      ]),
      ...scaled,
      field.mostlyTwoSided ? -size : size,
      draw ? (draw.min * CM) ** 2 : 0,
      draw && draw.max > 0 ? (draw.max * CM) ** 2 : Infinity,
      0,
      undefined,
      ...[0, 1, 2].flatMap((row) => [
        linear[row] / toVolume,
        linear[3 + row] / toVolume,
        linear[6 + row] / toVolume,
        back[row],
      ]),
      ...[0, 1, 2].map(
        (c) => length3(linear[c * 3], linear[c * 3 + 1], linear[c * 3 + 2]) / toVolume,
      ),
    ],
  }
}

const SPECIAL = [0, -0, 1, -1, NaN, Infinity, -Infinity, 5e-324, 1e-45, 1e39, 3.4028235677973366e38]

/** A seeded stream of placements of every kind: turned, sheared, singular, far, with specials. */
function placements(count: number) {
  const rnd = lcgRandom(11)
  const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]
  return Array.from({ length: count }, (_, n) => {
    const world = new Float64Array(16)
    for (let k = 0; k < 16; k++) world[k] = k % 4 === 3 ? 0 : (rnd() - 0.5) * 4
    world[15] = 1
    if (n % 5 === 1) world[3] = rnd() // Not affine: the corners divide by w.
    if (n % 5 === 2) world.fill(0, 4, 7) // A zero column.
    if (n % 5 === 3) world[Math.floor(rnd() * 16)] = pick(SPECIAL)
    if (n % 7 === 0) for (let k = 12; k < 15; k++) world[k] = rnd() * 1e7
    const min = [-rnd() - 0.1, -rnd() - 0.1, -rnd() - 0.1]
    const max = [rnd() + 0.1, rnd() + 0.1, rnd() + 0.1]
    if (n % 11 === 0) min[Math.floor(rnd() * 3)] = pick(SPECIAL)
    if (n % 13 === 0) spliceAll(max, 0, 3, min) // No volume at all: the factor is infinite.
    const field = fieldOf(min, max, n % 2 === 0, n % 17 === 0 ? [0, 1, 2] : [8, 16, 4])
    const drawDistance =
      n % 3 === 0 ? { min: rnd() * 5, max: n % 6 === 0 ? 0 : rnd() * 50 } : undefined
    const share = pick([0.5, 0, NaN, 1e39])
    return {
      source: { world, field, asset: n, instance: 2 ** 31 + n, flags: n & 7, drawDistance },
      share,
    }
  })
}

test('the records hold what their formulas say, and leave the words no formula names', () => {
  const outcomes = new Set<string>()
  for (const { source, share } of placements(4000)) {
    const index = source.asset & 3
    const { bounds, data } = written(source, share, index)
    const expected = spelled(source, share)
    const b = index * BOUNDS
    const d = index * DATA
    expected.bounds.forEach((v, k) => {
      if (v === undefined) assert.equal(bounds.u32[b + k], UNTOUCHED, `bounds word ${k}`)
      else
        assert.ok(
          Object.is(bounds.f32[b + k], Math.fround(v)),
          `bounds word ${k}: ${bounds.f32[b + k]} ${v}`,
        )
    })
    assert.equal(bounds.u32[b + 11], source.flags)
    expected.data.forEach((v, k) => {
      if (k === 23) assert.equal(data.u32[d + k], source.instance)
      else if (v === undefined) assert.equal(data.u32[d + k], UNTOUCHED, `data word ${k}`)
      else
        assert.ok(
          Object.is(data.f32[d + k], Math.fround(v)),
          `data word ${k}: ${data.f32[d + k]} ${v}`,
        )
    })
    assert.equal(data.u32[d + 39], source.asset)
    // Nothing past the record: the next one is whole.
    for (let k = 0; k < BOUNDS; k++) assert.equal(bounds.u32[b + BOUNDS + k], UNTOUCHED)
    for (let k = 0; k < DATA; k++) assert.equal(data.u32[d + DATA + k], UNTOUCHED)
    outcomes.add(`${bounds.f32[b]},${data.f32[d + 7]}`)
  }
  assert.ok(outcomes.size > 3000, `the placements differ: ${outcomes.size}`)
})

test('a record owes nothing to the one written before it', () => {
  const list = placements(64)
  const forward = list.map(({ source, share }) => written(source, share))
  // Backward, each has another one before it.
  for (let k = list.length - 1; k >= 0; k--) {
    const { bounds, data } = written(list[k].source, list[k].share)
    assert.deepEqual(bounds.u32, forward[k].bounds.u32, `bounds of placement ${k}`)
    assert.deepEqual(data.u32, forward[k].data.u32, `data of placement ${k}`)
  }
})

test('a placement’s world box is written into the array asked, in centimetres', () => {
  const world = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1]
  const field = fieldOf([-1, -2, -3], [1, 2, 3])
  const out = new Float64Array(6)
  assert.equal(objectWorldBox(out, world, field), out)
  assert.deepEqual([...out], [900, -200, -300, 1100, 200, 300])
})

test('a mesh mostly two-sided keeps its mark in the sign of its share, of no share too', () => {
  const world = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const biasOf = (twoSided: boolean, share: number) => {
    const field = fieldOf([-1, -2, -0.5], [1, 2, 0.5], twoSided)
    return written({ world, field, asset: 0, instance: 0, flags: 0 }, share).data.f32[19]!
  }
  for (const share of [0, 0.25]) {
    assert.ok(biasOf(true, share) < 0, `two-sided at ${share}: ${biasOf(true, share)}`)
    assert.ok(biasOf(false, share) > 0, `one-sided at ${share}`)
  }
  assert.ok(biasOf(false, 0) < 1e-9, 'the surface stays where it is')
})
