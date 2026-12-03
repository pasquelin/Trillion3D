// A height field written by region in the module (`terrain.cpp`): in place within the room its
// range was made with, whatever its count of Jolt's blocks, else made again over its heights
// untouched, every body meeting it after; waking the
// bodies over the ground it changed alone; a quad rank past the materials the last material, never
// a hole; a field of no ground written as any other.
// Needs the module built with `terrain.cpp`'s room and `jolt_field_remakes` (layout 25).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FLOAT32_MAX } from '../../../../math/src/constants.ts'
import { resolveShape } from '../../../../sdk-core/src/physics/kit.fixture.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { fieldModule, fieldOf, shape } from '../../physics/kit.fixture.ts'

/** Asserts the ground at each of `points` stands at `height(x, z)`, within `within` metres. */
function standsAt(
  ground: Awaited<ReturnType<typeof fieldModule>>,
  points: number[][],
  height: (x: number, z: number) => number,
  within: number,
) {
  for (const [x, z] of points) {
    const at = ground.down(x, z),
      want = height(x, z)
    assert.ok(Math.abs(at - want) < within, `(${x}, ${z}) at ${at}, not ${want}`)
  }
}

test("a flat field's first write and ten rising dabs stay in place, each where written", async () => {
  // 32 samples a side: 16 blocks of Jolt's.
  const field = fieldOf(32, () => 1.5)
  const ground = await fieldModule(field)
  ground.run(1)
  // A ridge along z, 0.3 m higher each dab at x 16, down to 1.5 m at the region's x edges.
  const dab = { x: 12, z: 12, width: 9, depth: 9 },
    ridge = (k: number) => (x: number) => 1.5 + 0.3 * k * (1 - Math.abs(x - 16) / 4)
  for (let k = 1; k <= 11; k++) {
    shape(field, dab, ridge(k))
    ground.write('heights', dab)
    ground.run(1)
  }
  assert.equal(ground.jolt.remakes(), 0, 'no write made the field again')
  const points = [13.5, 14.5, 15.75, 16.25, 17.5, 19.5].map((x) => [x, 16.5])
  standsAt(ground, points, ridge(11), 0.01)
})

test('a steep write keeps the ground around it to the millimetre', async () => {
  // A gentle slope, 1 cm a metre along x, whose blocks Jolt would quantize to 4 bits (16 blocks,
  // written in place); one sample raised 15 times as steeply.
  const field = fieldOf(32, (i) => 0.01 * i)
  const ground = await fieldModule(field)
  ground.run(1)
  const spike = { x: 16, z: 16, width: 1, depth: 1 }
  shape(field, spike, () => 0.3)
  ground.write('heights', spike)
  ground.run(1)
  // The quads of the blocks about the spike that do not touch it: the slope there.
  const around = [
    [14.5, 14.5],
    [14.5, 16.5],
    [14.5, 17.5],
    [17.5, 14.5],
    [17.5, 17.5],
    [16.5, 18.5],
  ]
  standsAt(ground, around, (x) => 0.01 * x, 0.001)
})

test('a write past the room the field was made with makes it again, landing where written', async () => {
  const field = fieldOf(32, (i) => 0.1 * i)
  const ground = await fieldModule(field)
  ground.run(1)
  // 80 m: past the field's 3.1 m and the 64 m of room above them.
  const peak = { x: 10, z: 10, width: 3, depth: 3 }
  shape(field, peak, () => 80)
  ground.write('heights', peak)
  ground.run(1)
  assert.equal(ground.jolt.remakes(), 1, 'made again once')
  standsAt(ground, [[10.5, 10.5]], () => 80, 0.05)
  // Blocks the peak's range leaves out keep the slope.
  standsAt(
    ground,
    [
      [6.5, 6.5],
      [6.5, 11.5],
      [15.5, 11.5],
      [11.5, 15.5],
    ],
    (x) => 0.1 * x,
    0.002,
  )
})

test('a write wakes the bodies over the ground it changed, not the rest of the field', async () => {
  const field = fieldOf(33, () => 0)
  const ground = await fieldModule(field)
  ground.cube(1, [4.5, 0.6, 4.5])
  ground.cube(2, [27.5, 0.6, 27.5])
  for (let s = 0; s < 600 && (s < 10 || ground.jolt.active() > 0); s++) ground.run(1)
  assert.equal(ground.jolt.active(), 0, 'both cubes asleep')
  const under = { x: 2, z: 2, width: 6, depth: 6 }
  shape(field, under, () => 0.2)
  ground.write('heights', under)
  ground.run(1)
  assert.equal(ground.jolt.active(), 1, 'the cube on the raised ground alone woke')
})

test('a quad rank past the materials is the last material, never a hole: made or written', async () => {
  // Words the page's check would refuse (`heightField.ts`), sent as they stand.
  const field = fieldOf(
    9,
    () => 0,
    () => 0,
  )
  const data = resolveShape(new Geometry(), { x: 1, y: 1, z: 1 }, 'static', field)
  const ranksAt = 2 + 2 + 9 * 9
  data.indices!.fill(7, ranksAt)
  const made = await fieldModule(field, [0, 0, 0], data)
  made.cube(1, [4.5, 0.6, 4.5])
  made.run(60)
  assert.ok(Math.abs(made.at(1)[1] - 0.5) < 0.05, `made: rests at ${made.at(1)[1]}`)
  const written = await fieldModule(
    fieldOf(
      9,
      () => 0,
      () => 0,
    ),
  )
  written.cube(1, [4.5, 0.6, 4.5])
  written.run(1)
  const all = { x: 0, z: 0, width: 8, depth: 8 }
  written.writer.heightFieldWrite(0, 'materials', all, new Array(64).fill(7), 8)
  written.run(60)
  assert.ok(Math.abs(written.at(1)[1] - 0.5) < 0.05, `written: rests at ${written.at(1)[1]}`)
})

test('a field of no ground takes heights written in place, the rest left without ground', async () => {
  const field = fieldOf(8, () => FLOAT32_MAX)
  const ground = await fieldModule(field)
  ground.run(1)
  assert.ok(Number.isNaN(ground.down(3.5, 3.5)), 'nothing to meet')
  const patch = { x: 2, z: 2, width: 4, depth: 4 }
  shape(field, patch, () => 1)
  ground.write('heights', patch)
  ground.run(1)
  standsAt(ground, [[3.5, 3.5]], () => 1, 0.001)
  assert.ok(Number.isNaN(ground.down(6.5, 6.5)), 'no ground where none was written')
  assert.equal(ground.jolt.remakes(), 0, 'written in place')
})

/** Spots `x, z` over a slope of 0.3 along x written `rise` higher over samples 12 to 21: in the
 *  written region, then about it. */
const DROPS = [
  [16.5, 16.5, 1],
  [26.5, 26.5, 0],
  [5.5, 5.5, 0],
  [16.5, 5.5, 0],
  [5.5, 16.5, 0],
  [26.5, 16.5, 0],
]

test('fresh cubes dropped in and out of a written region rest on it, raised 0.2 m or 1.5 m', async () => {
  // 33 samples, a terrain component's: 17 blocks, no power of two, where Jolt before its
  // `SetHeights` fix (#2119) wrote the range hierarchy at half its stride; 32: 16 blocks.
  for (const count of [33, 32])
    for (const rise of [0.2, 1.5]) {
      const slope = (x: number) => 0.3 * x
      const field = fieldOf(count, slope)
      const ground = await fieldModule(field)
      ground.run(1)
      const region = { x: 12, z: 12, width: 10, depth: 10 }
      shape(field, region, (i) => slope(i) + rise)
      ground.write('heights', region)
      ground.run(1)
      // Read once the step took the write.
      assert.equal(ground.jolt.remakes(), 0, `${count}, +${rise}: written in place`)
      DROPS.forEach(([x, z, raised], k) => ground.cube(k + 1, [x, slope(x) + rise * raised + 1, z]))
      ground.run(120)
      DROPS.forEach(([x, z, raised], k) => {
        // A cube resting on the slope stands its half side along the slope's normal over it.
        const [at, y] = ground.at(k + 1),
          over = y - slope(at) - rise * raised
        assert.ok(over > 0.45 && over < 0.6, `${count}, +${rise}: from (${x}, ${z}) at ${over}`)
      })
    }
})
