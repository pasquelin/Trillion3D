// The laid blades far from the terrain's origin (`layWgsl.ts`, `grassLaidStreak`): their profile keeps
// its precision kilometres out, they run on across the lines their tiles meet, and the shader reads
// its directions from the very words the CPU counts the cuts by.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { rand4dPcg32 } from '../../../../../../math/src/wgsl/sampling.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { grassLaidStreakWgsl, LAY_ANGLES, LAY_DIRECTIONS, LAY_TILE } from './layWgsl.ts'
import { type V2, type V3, type V4, cutsOf } from './layWgsl.fixture.ts'

const streak = shaderRun<{
  grassLaidStreak(q: V2, m: number, size: V2, whole: V2, part: V2, salt: number): V3
}>(wgslModule(grassLaidStreakWgsl), ['grassLaidStreak'], {})

const pcg = shaderRun<{ rand4dPcg32(p: V4): V4 }>(wgslModule(rand4dPcg32), ['rand4dPcg32'], {})

/** The direction the shader reads for the `m`-th of `LAY_ANGLES`: the table's words. */
const tableDirection = (m: number): V2 => [LAY_DIRECTIONS[2 * m]!, LAY_DIRECTIONS[2 * m + 1]!]

/** The streak a laid blade of `size` (wide, long) draws along the `k`-th direction at the point
 *  `rel` metres from the eye `eye` (the terrain's local x and z), each operation rounded by `r` —
 *  `Math.fround`, the device's float32, or none, the exact streak —: the eye taken into its tile
 *  and the cuts its corner adds counted on the CPU (`writeGrassLay`, `writeLayCuts`), the point's
 *  metres from the corner added in the shader (`grassLaidStreak`) along `direction`'s words — the
 *  table's (`LAY_DIRECTIONS`), or another a device would compute. `cell` the four words the blade
 *  is hashed by, `z` its profile across; the point from the corner, and the cuts, beside. */
function streakTwin(
  eye: V2,
  rel: V2,
  k: number,
  size: V2,
  r: (x: number) => number,
  direction = tableDirection,
) {
  const tile = eye.map((e) => Math.floor(e / LAY_TILE)) as V2,
    q = [0, 1].map((c) => r(r(eye[c]! - tile[c]! * LAY_TILE) + rel[c]!)) as V2
  const { cutWhole, cutPart } = cutsOf(tile, size),
    m = k & (LAY_ANGLES - 1),
    whole: V2 = [cutWhole[m]![0], cutWhole[m]![2]],
    part: V2 = [r(cutPart[m]![0]), r(cutPart[m]![2])]
  const d = direction(m)
  const v = r(part[0] + r(r(r(q[1] * d[0]) - r(q[0] * d[1])) / size[0])),
    j = Math.floor(v),
    i = (whole[0] + j) | 0
  // The column's stagger: its index times 2³² over the golden ratio, wrapped (`GOLDEN_WORD`).
  const stagger = (Math.imul(i, 0x9e3779b9) >>> 8) / 16777216
  const u =
    (whole[1] +
      Math.floor(r(r(part[1] + r(r(r(q[0] * d[0]) + r(q[1] * d[1])) / size[1])) + stagger))) |
    0
  const s = r(r(2 * r(v - j)) - 1)
  const cell: V4 = [i, u, m, 0]
  return { z: r(1 - r(s * s)), cell, q, whole, part }
}

test('the profile across a laid blade keeps its precision kilometres from the terrain’s origin: no steps across a blade', () => {
  const w = 0.006,
    k = 9,
    a = (k * 2 * Math.PI) / LAY_ANGLES,
    across: V2 = [-Math.sin(a), Math.cos(a)]
  const none = (x: number) => x
  // The twin is the shader, near the origin and kilometres out.
  for (const [eye, rel] of [
    [
      [3, 7],
      [0.4, -1.2],
    ],
    [
      [12.5, 40.25],
      [-2.3, 3.1],
    ],
    [
      [7000.37, -6811.2],
      [-9.3, 14.1],
    ],
  ] as [V2, V2][])
    for (let n = 0; n < 40; n++) {
      const at: V2 = [rel[0] + (across[0] * w * n) / 17, rel[1] + (across[1] * w * n) / 17]
      const want = streakTwin(eye, at, k, [w, 0.3], none),
        got = streak.grassLaidStreak(want.q, k, [w, 0.3], want.whole, want.part, 0),
        hashed = pcg.rand4dPcg32(want.cell).map((h) => Math.floor(h / 256) / 16777216)
      assert.ok(Math.abs(got[2] - want.z) < 1e-6, `${got} ≠ ${want.z}`)
      assert.deepEqual([got[0], got[1]], hashed.slice(0, 2), 'the blade the twin hashes')
    }
  // Seven kilometres out, stepped across two blades by a 64th of one, the device's float32 draws
  // the profile the exact arithmetic does.
  for (const eye of [
    [7000.37, -6811.2],
    [-5123.9, 7400.05],
  ] as V2[]) {
    let worst = 0
    for (let n = 0; n < 128; n++) {
      const rel: V2 = [1.3 + (across[0] * w * n) / 64, -2.1 + (across[1] * w * n) / 64]
      const f32 = streakTwin(eye, rel, k, [w, 0.3], Math.fround).z,
        exact = streakTwin(eye, rel, k, [w, 0.3], none).z
      worst = Math.max(worst, Math.abs(f32 - exact))
    }
    assert.ok(worst < 0.02, `off by ${worst} at ${eye}`)
  }
})

test('the laid blades run on across the lines their tiles meet, near the terrain’s origin and 7 km out, and are the same blades from an eye in another tile', () => {
  // Across a line x = 64 n or z = 64 n by a 256th of a blade either side, the same blade — hashed
  // by the same four words — and its profile on as between two such points within a tile, in the
  // device's float32; a point seen from an eye a tile or two away, the same blade.
  const size: V2 = [0.006, 0.3],
    e = size[0] / 256
  let crossed = 0
  for (const eye of [
    [60.3, 21.7],
    [7037.2, -6811.4],
    [-5190.6, 7400.05],
  ] as V2[])
    for (const k of [3, 9, 50, 77, 120])
      for (let m = 0; m < 24; m++) {
        for (const axis of [0, 1]) {
          // The line nearest the eye along this axis.
          const line = Math.round(eye[axis]! / LAY_TILE) * LAY_TILE,
            other = eye[1 - axis]! - 3.1 + m * 0.2591
          const point = (off: number): V2 =>
            (axis === 0 ? [line + off, other] : [other, line + off]) as V2
          const rel = (p: V2): V2 => [p[0] - eye[0], p[1] - eye[1]]
          const exact = streakTwin(eye, rel(point(0)), k, size, (x) => x)
          // A point on a blade's edge or end is left: either side is another blade by right.
          const a = (k * 2 * Math.PI) / LAY_ANGLES,
            p = point(0),
            v = (p[1] * Math.cos(a) - p[0] * Math.sin(a)) / size[0]
          if (Math.abs(v - Math.round(v)) < 0.02) continue
          const before = streakTwin(eye, rel(point(-e)), k, size, Math.fround),
            after = streakTwin(eye, rel(point(e)), k, size, Math.fround)
          crossed++
          assert.deepEqual(after.cell, before.cell, `the same blade across ${line} at ${eye}, ${k}`)
          assert.ok(
            Math.abs(after.z - before.z) < 0.05,
            `${before.z} → ${after.z} across ${line} at ${eye}, ${k}`,
          )
          // From an eye a tile over, the same blade at the same place.
          const moved: V2 = [eye[0] + 1.3 * LAY_TILE, eye[1] - 0.7 * LAY_TILE],
            seen = streakTwin(moved, [p[0] - moved[0], p[1] - moved[1]], k, size, Math.fround)
          assert.deepEqual(seen.cell, exact.cell, `the same blade from ${moved}`)
        }
      }
  assert.ok(crossed > 500, `${crossed} crossings`)
})

test('the shader reads its directions from the very float32 words the CPU counts the cuts by, so a tile’s line is crossed with no jump however imprecise a device’s cos', () => {
  // The table the program holds: the CPU's words, written exactly, and no cos or sin of its own.
  const text = wgslModule(grassLaidStreakWgsl),
    table = /GRASS_LAY_DIRECTION=array<vec2f,(\d+)>\((.*?)\);/.exec(text)
  assert.ok(table, 'a constant table of directions')
  assert.equal(Number(table[1]), LAY_ANGLES)
  const read = [...table[2]!.matchAll(/vec2f\(([^,]+),([^)]+)\)/g)].flatMap((w) => [
    Number(w[1]),
    Number(w[2]),
  ])
  assert.deepEqual(read, Array.from(LAY_DIRECTIONS), 'the same words')
  assert.ok(
    read.every((w) => Math.fround(w) === w),
    'each a float32',
  )
  const body = /fn grassLaidStreak[^]*?\n}/.exec(text)![0]
  assert.ok(!/\b(cos|sin)\(/.test(body), 'no direction of the device’s own')
  // The shipped shader, its cuts counted on the CPU, at a point a 256th of a blade either side of
  // the tile's line x = 64 n, 7 km out: seen from the tile on either side, the same blade.
  const size: V2 = [0.006, 0.3]
  const seenFrom = (tile: V2, p: V2, m: number) => {
    const { cutWhole, cutPart } = cutsOf(tile, size),
      q: V2 = [p[0] - tile[0] * LAY_TILE, p[1] - tile[1] * LAY_TILE]
    const got = streak.grassLaidStreak(
      q,
      m,
      size,
      [cutWhole[m]![0], cutWhole[m]![2]],
      [cutPart[m]![0], cutPart[m]![2]],
      0,
    )
    return [got[0], got[1]]
  }
  // A device's cos and sin off by 2⁻¹¹ of their own size, as WGSL allows: the cuts the CPU counts
  // from the table no longer meet the streaks it draws from the corner.
  const offCos = (m: number): V2 => {
    const [c, s] = tableDirection(m)
    return [c * (1 + 2 ** -11), s * (1 - 2 ** -11)]
  }
  let crossed = 0,
    jumped = 0
  for (const m of [3, 9, 50, 77, 120])
    for (let n = 0; n < 24; n++) {
      const line = 110 * LAY_TILE,
        z = -6811.4 + n * 0.2591,
        tiles: [V2, V2] = [
          [line / LAY_TILE - 1, Math.floor(z / LAY_TILE)],
          [line / LAY_TILE, Math.floor(z / LAY_TILE)],
        ]
      // A point on a blade's edge is left: either side is another blade by right.
      const [dx, dy] = tableDirection(m),
        v = (z * dx - line * dy) / size[0]
      if (Math.abs(v - Math.round(v)) < 0.02) continue
      crossed++
      for (const off of [-size[0] / 256, size[0] / 256]) {
        const p: V2 = [line + off, z]
        assert.deepEqual(seenFrom(tiles[0], p, m), seenFrom(tiles[1], p, m), `at ${p}, ${m}`)
      }
      // The same crossing, its streaks turned by a device's cos: another blade, often.
      const eye: V2 = [line - 0.5, z],
        before = streakTwin(eye, [-size[0] / 256, 0], m, size, Math.fround, offCos),
        after = streakTwin([line + 0.5, z], [size[0] / 256 - 0.5, 0], m, size, Math.fround, offCos)
      if (before.cell.join() !== after.cell.join()) jumped++
    }
  assert.ok(crossed > 80, `${crossed} crossings`)
  assert.ok(jumped > crossed / 2, `a device's cos would jump at ${jumped}/${crossed}`)
})
