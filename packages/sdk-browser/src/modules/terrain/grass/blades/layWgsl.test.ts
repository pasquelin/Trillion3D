// The fine grass laid by a step (`layWgsl.ts`): the shipped text run as the shaders run it
// (`shaderRun`) against the cover's own twin (`fineLit`) and the field's (`pushBend`), and the
// blend the pass lays it by (`layPass.ts`) — toward the laid grass at a fresh step, the surface
// left bit for bit once the wake has stood back up.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { createCoverValues, fineLit, writeCoverColour } from '../groundCover.ts'
import { blades } from './bladesFrame.fixture.ts'
import { bladeLeafArea, bladeTrample } from './blade.ts'
import {
  grassLaidBladeWgsl,
  grassLaidStreakWgsl,
  grassLaySharesWgsl,
  grassLaySpanWgsl,
  grassLaysOnWgsl,
  LAID_HEIGHT,
  LAID_ROUGHNESS,
  LAY_ANGLES,
  LAY_TILE,
} from './layWgsl.ts'
import { pushBend } from './pushField.fixture.ts'
import {
  FIRST_PERSON_SURFACE_FLAG,
  NO_MARKS_SURFACE_FLAG,
} from '../../../../materials/surface/surfaceModel.ts'
import { MODEL_FLAG } from '../../../../materials/surface/surfaceModelWord.ts'
import { BLADE_SURFACE_FLAGS } from './bladeWgsl.ts'
import { PUSH_LIFE_SECONDS } from './pushWgsl.ts'

type V2 = [number, number]
type V3 = [number, number, number]
type V4 = [number, number, number, number]

const blade = shaderRun<{
  grassLaidBlade(rest: V2, tile: V2, dir: V2, size: V4, b: number): V4
}>(wgslModule(grassLaidBladeWgsl), ['grassLaidBlade'], {})
/** The laid grass at `q`, the terrain's local x and z, taken from the origin's tile. */
const laidAt = (q: V2, dir: V2, size: V4, b: number) =>
  blade.grassLaidBlade(q, [0, 0], dir, size, b)

const streak = shaderRun<{
  grassLaidStreak(q: V2, tile: V2, k: number, size: V2, salt: number): [number, number, number]
}>(wgslModule(grassLaidStreakWgsl), ['grassLaidStreak'], {})

const span = shaderRun<{
  grassLaySpan(rel: V3, step: V3, n: V3): number
}>(wgslModule(grassLaySpanWgsl), ['grassLaySpan'], {})

const on = shaderRun<{
  grassLaysOn(flags: number, off: number, reach: number): boolean
}>(wgslModule(grassLaysOnWgsl), ['grassLaysOn'], {})

const shader = shaderRun<{
  grassFineShade(leaf: number, w: number, mu: number): number
  grassLayShares(push: V2, trample: V4, cover: V4, w: number): V2
}>(wgslModule(grassLaySharesWgsl), ['grassFineShade', 'grassLayShares'], {})

/** The variety's wake, as the pass's uniform holds it (`bladeTrample`). */
function trampleOf(variety = blades) {
  const f = new Float32Array(4)
  bladeTrample(f, 0, variety.blades)
  return [...f] as V4
}
/** The variety's cover, as the pass's uniform holds it. */
const coverOf = (variety = blades): V4 => [
  variety.groundCover,
  bladeLeafArea(variety),
  variety.allowedDensityRange[0],
  variety.allowedDensityRange[1],
]
/** A push of a step `age` seconds old (`pushDeposit`'s clock), at full strength along x. */
const pushAged = (age: number): V2 => [1 - age / PUSH_LIFE_SECONDS, 0]

/** `grassLayShares`' twin: the cover's fine grass (`fineLit`) and the field's bend (`pushBend`). */
function sharesTwin(push: V2, trample: V4, cover: V4, w: number): V2 {
  if (!(w > cover[2] && cover[3] >= w)) return [0, 0]
  const b = Math.min(Math.hypot(...pushBend(push, trample)), 1),
    f = Math.min(cover[0] * w, 1 - 1e-6)
  if (!(b > 0) || !(f > 0)) return [0, 0]
  const values = createCoverValues()
  values.reach[3] = cover[1]
  const mu = -Math.log(1 - f)
  return [f * (1 - fineLit(values, w, mu) / mu) * b, f * b]
}

/** The pass's blend (`layPass.ts`), in float32 as the target holds it: the colour `C · (1 + k·b)
 *  + k·a`, the roughness toward the laid one by its share. */
function blend(colour: readonly number[], rough: number, shares: V2, laid: readonly number[]) {
  const f = Math.fround
  const [k, r] = shares
  return {
    colour: colour.map((c, i) => f(f(c * f(1 + f(k * laid[3]!))) + f(k * laid[i]!))),
    roughness: f(f(r * laid[4]!) + f(rough * f(1 - r))),
  }
}

test("the shader's shade of the fine grass is the cover's, `fineLit / μ`", () => {
  const values = createCoverValues()
  for (const leaf of [0.5, 2, 6])
    for (const w of [0.2, 0.6, 1])
      for (const g of [0.3, 0.85, 0.99]) {
        values.reach[3] = leaf
        const mu = -Math.log(1 - g * w)
        const got = shader.grassFineShade(leaf, w, mu),
          want = fineLit(values, w, mu) / mu
        assert.ok(Math.abs(got - want) <= 1e-6, `${got} ≠ ${want} at ${leaf}, ${w}, ${g}`)
      }
})

test('the shader lays the shares its twin does, at every age of a step and weight', () => {
  const trample = trampleOf(),
    cover = coverOf()
  for (let age = 0; age <= PUSH_LIFE_SECONDS; age += 0.25)
    for (const w of [0, 0.3, 1]) {
      const push = pushAged(age)
      const got = shader.grassLayShares(push, trample, cover, w),
        want = sharesTwin(push, trample, cover, w)
      assert.ok(
        Math.abs(got[0] - want[0]) <= 1e-6 && Math.abs(got[1] - want[1]) <= 1e-6,
        `${got} ≠ ${want} at ${age} s, ${w}`,
      )
    }
})

test('a fresh full step lays the fine grass: lighter, toward the laid grass, smoother; stood up after trampleHold + trampleDuration, the surface bit for bit', () => {
  const trample = trampleOf(),
    cover = coverOf()
  const laid = new Float64Array(5)
  writeCoverColour(blades, laid, 0, LAID_HEIGHT)
  laid[4] = LAID_ROUGHNESS * blades.blades.roughness
  // The covered ground of a meadow, as the graph leaves it, in float32.
  const colour = [0.035, 0.06, 0.018].map(Math.fround),
    rough = Math.fround(0.68)
  const fresh = shader.grassLayShares(pushAged(0), trample, cover, 1)
  assert.ok(fresh[0] > 0.05 && fresh[1] > 0.5, `laid by ${fresh}`)
  const now = blend(colour, rough, fresh, laid)
  const toward = (c: readonly number[]) =>
    Math.hypot(...c.map((v, i) => v - (laid[i]! + laid[3]! * colour[i]!)))
  assert.ok(toward(now.colour) < toward(colour), 'nearer the laid grass')
  for (let i = 0; i < 3; i++) assert.ok(now.colour[i]! > colour[i]!, `lighter in ${i}`)
  assert.ok(now.roughness < rough, 'smoother')
  // The wake stands back up by `trampleHold + trampleDuration` (the stiffness shortens it).
  const { trampleHold, trampleDuration } = blades.blades
  for (const age of [trample[1], trampleHold + trampleDuration]) {
    const shares = shader.grassLayShares(pushAged(age), trample, cover, 1)
    assert.deepEqual(shares, [0, 0], `nothing laid at ${age} s`)
    const left = blend(colour, rough, shares, laid)
    assert.deepEqual(left.colour, colour, 'the colour bit for bit')
    assert.equal(left.roughness, rough, 'the roughness bit for bit')
  }
  // No push, no fine grass, a weight it grows none at: nothing laid.
  assert.deepEqual(shader.grassLayShares([0, 0], trample, cover, 1), [0, 0])
  assert.deepEqual(
    shader.grassLayShares(pushAged(0), trample, [0, ...cover.slice(1)] as V4, 1),
    [0, 0],
  )
  assert.deepEqual(shader.grassLayShares(pushAged(0), trample, cover, 0), [0, 0])
})

/** The variety's laid blades, as the pass's uniform holds them, seen at `footprint` metres a
 *  pixel: their mean width and length, their tone's variation. */
const bladeOf = (footprint: number, variety = blades): V4 => [
  (variety.blades.width[0] + variety.blades.width[1]) / 2,
  (variety.blades.height[0] + variety.blades.height[1]) / 2,
  variety.blades.colorVariation,
  footprint,
]
/** `n` points of a 2 m square about (1200, −830), the terrain's metres, by a fixed walk. */
function points(n: number): V2[] {
  const out: V2[] = []
  for (let k = 0; k < n; k++)
    out.push([1200 + ((k * 0.7548776662) % 1) * 2, -830 + ((k * 0.569840291) % 1) * 2])
  return out
}
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length
const spread = (v: number[]) => Math.sqrt(mean(v.map((x) => (x - mean(v)) ** 2)))

test('laid, the fine grass shows its blades: streaks along the push, a tone each, a sheen across, its mean the even laid grass', () => {
  const size = bladeOf(0.001),
    [width, length, variation] = size
  // Drawn along each of its directions (`LAY_ANGLES` a turn), the streaks follow the push.
  for (const angle of [0, (5 / 64) * 2 * Math.PI, (41 / 64) * 2 * Math.PI]) {
    const dir: V2 = [Math.cos(angle), Math.sin(angle)],
      across: V2 = [-dir[1], dir[0]]
    const at = (q: V2, along: number, side: number): V2 => [
      q[0] + dir[0] * along + across[0] * side,
      q[1] + dir[1] * along + across[1] * side,
    ]
    let alongSame = 0,
      acrossSame = 0
    const tones: number[] = [],
      sheens: number[] = []
    for (const q of points(400)) {
      const here = laidAt(q, dir, size, 1)
      tones.push(here[0])
      sheens.push(here[1])
      assert.equal(here[2], 1, 'a full bend lays every blade')
      // A step along the push a tenth of a blade's length stays on its blade, mostly; one across
      // two blades' width is another blade, mostly.
      const same = (p: V2) => Math.abs(laidAt(p, dir, size, 1)[0] - here[0]) < 1e-3 * variation
      if (same(at(q, length / 10, 0))) alongSame++
      if (same(at(q, 0, 2 * width))) acrossSame++
    }
    assert.ok(alongSame > 280, `along the push, the same blade ${alongSame}/400 at ${angle}`)
    assert.ok(acrossSame < 100, `across it, another ${acrossSame}/400 at ${angle}`)
    assert.ok(spread(tones) > 0.4 * variation, `a tone each, ${spread(tones)}`)
    assert.ok(Math.abs(mean(tones)) < 0.1 * variation, `even on average, ${mean(tones)}`)
    assert.ok(spread(sheens) > 0.1, `a sheen across each blade, ${spread(sheens)}`)
    assert.ok(
      Math.abs(mean(sheens) - 1) < 0.05,
      `the laid grass’s light on average, ${mean(sheens)}`,
    )
  }
})

test('between two of its directions the streaks still run along the push, far more alike along it than across', () => {
  const size = bladeOf(0.001),
    [width, length] = size
  for (const angle of [0.65, 2.4, -1.3]) {
    const dir: V2 = [Math.cos(angle), Math.sin(angle)]
    let along = 0,
      across = 0
    for (const q of points(400)) {
      const here = laidAt(q, dir, size, 1)[0]
      const tone = (a: number, s: number) =>
        laidAt([q[0] + dir[0] * a - dir[1] * s, q[1] + dir[1] * a + dir[0] * s], dir, size, 1)[0]
      along += Math.abs(tone(length / 10, 0) - here)
      across += Math.abs(tone(0, 2 * width) - here)
    }
    assert.ok(along < 0.5 * across, `along ${along}, across ${across} at ${angle}`)
  }
})

test('the laid grass is the same wherever the eye stands, ragged at the push’s rim, even where a blade is under a pixel', () => {
  const dir: V2 = [0.6, 0.8]
  for (const q of points(50)) {
    // Its place alone says it: read twice, read in another order, the same.
    assert.deepEqual(laidAt(q, dir, bladeOf(0.001), 0.4), laidAt(q, dir, bladeOf(0.001), 0.4))
    assert.equal(laidAt(q, dir, bladeOf(0.001), 0)[2], 0, 'no bend lays none')
    // Taken from another tile than the origin's — an eye elsewhere —, the same blades.
    const there = blade.grassLaidBlade(
        [q[0] + 3 * LAY_TILE, q[1] - 7 * LAY_TILE],
        [-3, 7],
        dir,
        bladeOf(0.001),
        0.4,
      ),
      here = laidAt(q, dir, bladeOf(0.001), 0.4)
    for (let c = 0; c < 4; c++)
      assert.ok(Math.abs(there[c]! - here[c]!) < 1e-9, `${there} ≠ ${here}`)
  }
  // At the rim, where the push bends the blades a little, some lie and some stand.
  const liesAt = (b: number) => points(400).map((q) => laidAt(q, dir, bladeOf(0.001), b)[2])
  const some = liesAt(0.3).filter((v) => v > 0).length
  assert.ok(some > 40 && some < 360, `${some}/400 laid at the rim`)
  let before = 0
  for (const b of [0.1, 0.3, 0.5, 0.7, 0.9, 1]) {
    const now = mean(liesAt(b))
    assert.ok(now > before, `laid more as the bend grows: ${now} at ${b}`)
    before = now
  }
  // A pixel wider than a tuft of blades sees their mean: no tone, no sheen, the bend itself.
  for (const q of points(50))
    for (const b of [0.2, 0.7]) {
      const far = laidAt(q, dir, bladeOf(1), b)
      assert.deepEqual([far[0], far[1]], [0, 1], 'their mean')
      assert.ok(Math.abs(far[2] - b) < 1e-6, 'the bend itself')
    }
  // Seen ever wider, the streaks fade out smoothly: no step a pixel could flicker on.
  const q = points(1)[0]!
  let was = laidAt(q, dir, bladeOf(0), 1)[1]
  for (let fp = 0.00025; fp <= 0.05; fp += 0.00025) {
    const now = laidAt(q, dir, bladeOf(fp), 1)[1]
    assert.ok(Math.abs(now - was) < 0.05, `${was} → ${now} at ${fp} m a pixel`)
    was = now
  }
})

test('a blade of no width or no length lays the even laid grass, never a NaN', () => {
  const dir: V2 = [0.6, 0.8]
  for (const size of [
    [0, 0.3, 0.2, 0.001],
    [0.006, 0, 0.2, 0.001],
    [0, 0, 0.2, 0],
  ] as V4[])
    for (const q of points(20))
      for (const b of [0.3, 1]) {
        const laid = laidAt(q, dir, size, b)
        assert.ok(
          laid.every((v) => Number.isFinite(v)),
          `${laid} at ${size}`,
        )
        assert.deepEqual([laid[0], laid[1]], [0, 1], 'their mean')
        assert.ok(Math.abs(laid[2] - b) < 1e-6, 'the bend itself')
      }
})

test('at the rim, the tufts seen one by one lie on average by the bend itself, as a pixel wider than a tuft sees it: no ring where the pixel widens', () => {
  const dir: V2 = [0.6, 0.8],
    at = points(2000)
  for (const b of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const near = mean(at.map((q) => laidAt(q, dir, bladeOf(0), b)[2]))
    assert.ok(Math.abs(near - b) < 0.03, `seen near, laid by ${near} on average at ${b}`)
  }
})

/** The profile across a laid blade of width `w` along the `k`-th direction (`grassLaidStreak`'s
 *  `z`) at the point `rel` metres from the eye `eye` (the terrain's local x and z), each operation
 *  rounded by `r` — `Math.fround`, the device's float32, or none, the exact profile —: the eye
 *  taken into its tile on the CPU (`writeGrassLay`), the point into its own in the shader
 *  (`grassLaidBlade`). Its point in its tile and the tile's index beside. */
function profileTwin(eye: V2, rel: V2, k: number, w: number, r: (x: number) => number) {
  const tile = eye.map((e) => Math.floor(e / LAY_TILE)),
    rest = [0, 1].map((c) => r(r(eye[c]! - tile[c]! * LAY_TILE) + rel[c]!)),
    t = rest.map((e) => Math.floor(r(e * r(1 / LAY_TILE)))),
    q = [0, 1].map((c) => r(rest[c]! - r(t[c]! * LAY_TILE))) as V2
  const a = r(k * r((2 * Math.PI) / LAY_ANGLES)),
    d = [r(Math.cos(a)), r(Math.sin(a))] as const
  const v = r(r(r(q[1] * d[0]) - r(q[0] * d[1])) / w)
  const s = r(r(2 * r(v - Math.floor(v))) - 1)
  return { z: r(1 - r(s * s)), q, tile: [tile[0]! + t[0]!, tile[1]! + t[1]!] as V2 }
}

test('the profile across a laid blade keeps its precision kilometres from the terrain’s origin: no steps across a blade', () => {
  const w = 0.006,
    k = 9,
    a = (k * 2 * Math.PI) / LAY_ANGLES,
    across: V2 = [-Math.sin(a), Math.cos(a)]
  const none = (x: number) => x
  // The twin is the shader near the origin.
  for (const [eye, rel] of [
    [
      [3, 7],
      [0.4, -1.2],
    ],
    [
      [12.5, 40.25],
      [-2.3, 3.1],
    ],
  ] as [V2, V2][])
    for (let n = 0; n < 40; n++) {
      const at: V2 = [rel[0] + (across[0] * w * n) / 17, rel[1] + (across[1] * w * n) / 17]
      const want = profileTwin(eye, at, k, w, none),
        got = streak.grassLaidStreak(want.q, want.tile, k, [w, 0.3], 0)[2]
      assert.ok(Math.abs(got - want.z) < 1e-6, `${got} ≠ ${want.z}`)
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
      const f32 = profileTwin(eye, rel, k, w, Math.fround).z,
        exact = profileTwin(eye, rel, k, w, none).z
      worst = Math.max(worst, Math.abs(f32 - exact))
    }
    assert.ok(worst < 0.02, `off by ${worst} at ${eye}`)
  }
})

test('a pixel spans on the ground its step over the sine the eye sees the ground at, against the ground’s own normal', () => {
  const r = Math.SQRT1_2,
    pixel = 0.002
  // A slope of 45° seen square on, along its normal: the pixel's own width, however the slope
  // leans from the world's up.
  for (const n of [
    [-r, r, 0],
    [0, r, r],
    [0, 1, 0],
  ] as V3[]) {
    const rel: V3 = [-4 * n[0], -4 * n[1], -4 * n[2]],
      across = n[1] === 1 ? ([1, 0, 0] as V3) : ([n[1], -n[0] - n[2], 0] as V3),
      norm = Math.hypot(...across)
    const step = across.map((c) => (c / norm) * pixel) as V3
    const got = span.grassLaySpan(rel, step, n)
    assert.ok(Math.abs(got - pixel) < 1e-9, `${got} for ${pixel} on ${n}`)
  }
  // Seen at 30° from the slope, twice the step; grazing, at most 1 / GRAZING times it.
  const n: V3 = [-r, r, 0],
    up30: V3 = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6), 0]
  // A direction 30° above the slope's plane, down its fall line toward it.
  const fall: V3 = [r, r, 0]
  const at30 = [0, 1, 2].map((c) => -(up30[0] * fall[c]! + up30[1] * n[c]!) * 5) as V3
  assert.ok(Math.abs(span.grassLaySpan(at30, [0, 0, pixel], n) - 2 * pixel) < 1e-9)
  assert.ok(
    Math.abs(span.grassLaySpan([3 * fall[0], 3 * fall[1], 0], [0, 0, pixel], n) - 20 * pixel) <
      1e-9,
    'grazing, the floor',
  )
})

test('the fine grass is laid on the ground’s own surfaces alone: never on a body that moves, a blade, nothing lit', () => {
  const ground = MODEL_FLAG.physical
  assert.equal(on.grassLaysOn(ground, 0.01, 0.03), true, 'the terrain at the ground')
  assert.equal(on.grassLaysOn(MODEL_FLAG.diffuse, -0.02, 0.03), true, 'below it')
  assert.equal(on.grassLaysOn(ground, 0.05, 0.03), false, 'past its reach')
  for (const flags of [
    ground | NO_MARKS_SURFACE_FLAG,
    BLADE_SURFACE_FLAGS,
    ground | FIRST_PERSON_SURFACE_FLAG,
    0,
  ])
    assert.equal(on.grassLaysOn(flags, 0, 0.03), false, `not on ${flags.toString(2)}`)
})
