// The fine grass laid by a step (`layWgsl.ts`): the shipped text run as the shaders run it
// (`shaderRun`) against the cover's share of fine grass and the field's bend (`pushBend`), and the
// blend the pass lays it by (`layPass.ts`) — streaks about the colour that lay there at a fresh
// step, never lighter on average, nothing on bare ground, the surface left bit for bit once the
// wake has stood back up; laid on the ground's own surfaces alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { blades } from './bladesFrame.fixture.ts'
import { bladeRoughness, bladeTrample } from './blade.ts'
import {
  grassLayCoverWgsl,
  grassLayReachWgsl,
  grassLaySpanWgsl,
  grassLaysOnWgsl,
  LAY_SLACK,
} from './layWgsl.ts'
import { pushBend } from './pushField.fixture.ts'
import {
  FIRST_PERSON_SURFACE_FLAG,
  NO_MARKS_SURFACE_FLAG,
} from '../../../../materials/surface/surfaceModel.ts'
import { MODEL_FLAG } from '../../../../materials/surface/surfaceModelWord.ts'
import { BLADE_SURFACE_FLAGS } from './bladeWgsl.ts'
import { PUSH_LIFE_SECONDS } from './pushWgsl.ts'
import { type V2, type V3, type V4, laidAt, bladeOf, points, spread } from './layWgsl.fixture.ts'

const span = shaderRun<{
  grassLaySpan(rel: V3, step: V3, n: V3): number
}>(wgslModule(grassLaySpanWgsl), ['grassLaySpan'], {})

const reachOf = shaderRun<{
  grassLayReach(ground: V2, span: number, n: V3): number
}>(wgslModule(grassLayReachWgsl), ['grassLayReach'], {})

const on = shaderRun<{
  grassLaysOn(flags: number, off: number, reach: number): boolean
}>(wgslModule(grassLaysOnWgsl), ['grassLaysOn'], {})

const shader = shaderRun<{
  grassLayCover(cover: V4, w: number): number
}>(wgslModule(grassLayCoverWgsl), ['grassLayCover'], {})

/** The variety's wake, as the pass's uniform holds it (`bladeTrample`). */
function trampleOf(variety = blades) {
  const f = new Float32Array(4)
  bladeTrample(f, 0, variety.blades)
  return [...f] as V4
}

/** The variety's cover, as the pass's uniform holds it. */
const coverOf = (variety = blades): V4 => [
  variety.groundCover,
  variety.allowedDensityRange[0],
  variety.allowedDensityRange[1],
  0,
]

/** A push of a step `age` seconds old (`pushDeposit`'s clock), at full strength along x. */
const pushAged = (age: number): V2 => [1 - age / PUSH_LIFE_SECONDS, 0]

/** The bend a push lays the fine grass by, as the fragment reads it. */
const bendOf = (push: V2, trample: V4) => Math.min(Math.hypot(...pushBend(push, trample)), 1)

/** `grassLayCover`'s twin: the cover's fine grass, `groundCover · w` where the variety grows. */
const coverTwin = (cover: V4, w: number) =>
  w > cover[1] && cover[2] >= w ? Math.min(cover[0] * w, 1) : 0

/** The pass's blend (`layPass.ts`) of the fragment's laid blade `laid` (`grassLaidBlade`) over the
 *  fine grass's share `f`, in float32 as the target holds it: the colour times `1 + s · (m − 1)`,
 *  `s = f · laid.z`, `m` the streak's tone times its sheen; the roughness toward the laid one by
 *  `s`. */
function blend(
  colour: readonly number[],
  rough: number,
  f: number,
  laid: readonly number[],
  laidRough: number,
) {
  const r = Math.fround,
    s = f * laid[2]!,
    tone = [1.1, 1, 0.7].map((k) => Math.max(1 + laid[0]! * k, 0))
  return {
    colour: colour.map((c, i) => r(c * r(1 + s * (laid[1]! * tone[i]! - 1)))),
    roughness: r(r(r(s) * laidRough) + r(rough * r(1 - r(s)))),
  }
}

test('the shader takes the share of fine grass its twin does: groundCover · w where the variety grows, none on bare ground', () => {
  const cover = coverOf()
  for (const w of [0, 1e-3, 0.05, 0.3, 1]) {
    const got = shader.grassLayCover(cover, w)
    assert.ok(Math.abs(got - coverTwin(cover, w)) <= 1e-6, `${got} at ${w}`)
  }
  assert.equal(shader.grassLayCover(cover, 0), 0, 'off its layer, bare ground: none')
  assert.equal(shader.grassLayCover([0.85, 0.4, 1, 0], 0.3), 0, 'under its range: none')
  assert.equal(shader.grassLayCover([0.85, 0, 0.5, 0], 0.7), 0, 'over its range: none')
  assert.equal(shader.grassLayCover([0, 0, 1, 0], 1), 0, 'no fine grass: none')
})

test('a fresh full step lays the fine grass in streaks, its colour on average as it lay, never a band painted lighter, and rougher; nothing on bare ground, nor once it stood up', () => {
  const trample = trampleOf(),
    cover = coverOf(),
    laidRough = bladeRoughness(blades.blades.roughness, 1)
  // The covered ground of a meadow, as the graph leaves it, in float32.
  const colour = [0.035, 0.06, 0.018].map(Math.fround),
    rough = Math.fround(0.68)
  const b = bendOf(pushAged(0), trample),
    f = shader.grassLayCover(cover, 1)
  assert.ok(b >= 0.99 * blades.blades.trampleDepth && f > 0.5, `laid by ${b}, over ${f}`)
  const size = bladeOf(0.001),
    dir: V2 = [1, 0]
  const sums = [0, 0, 0],
    seen: number[] = []
  const all = points(400)
  for (const q of all) {
    const laid = laidAt(q, dir, size, b)
    const now = blend(colour, rough, f, laid, laidRough)
    for (let k = 0; k < 3; k++) sums[k]! += now.colour[k]! / colour[k]! / all.length
    seen.push(now.colour[1]!)
    // Rougher: leaves pressed flat cross and curl, never a sheet that mirrors a low sun.
    assert.ok(now.roughness >= rough, 'never smoother')
    // On bare ground — the layer's weight 0 — the very same blade lays nothing: the surface bit for bit.
    const bare = blend(colour, rough, shader.grassLayCover(cover, 0), laid, laidRough)
    assert.deepEqual(bare.colour, colour, 'bare ground: the colour bit for bit')
    assert.equal(bare.roughness, rough, 'bare ground: the roughness bit for bit')
  }
  for (let k = 0; k < 3; k++)
    assert.ok(Math.abs(sums[k]! - 1) < 0.03, `channel ${k}: ${sums[k]} its colour on average`)
  assert.ok(spread(seen) > 0.05 * colour[1]!, `streaked: ${spread(seen)}`)
  // The wake stands back up by `trampleHold + trampleDuration` (the stiffness shortens it): no
  // bend, the pixel discarded, the surface as the resolve wrote it.
  const { trampleHold, trampleDuration } = blades.blades
  for (const age of [trample[1], trampleHold + trampleDuration])
    assert.equal(bendOf(pushAged(age), trample), 0, `nothing laid at ${age} s`)
  assert.equal(bendOf([0, 0], trample), 0, 'no push: nothing laid')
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

test('a terrain drawn off its clipmap by what its material declares is still the ground laid, on every slope; one that moves nothing, no farther than the slack and the pixel', () => {
  // Nothing moved: the slack and the pixel's span alone, whatever the slope — a plank 5 cm up is
  // never the ground.
  for (const n of [
    [0, 1, 0],
    [0.6, 0.8, 0],
  ] as V3[]) {
    const reach = reachOf.grassLayReach([LAY_SLACK, 0], 0.002, n)
    assert.ok(Math.abs(reach - (LAY_SLACK + 0.002)) < 1e-7, `${reach} on ${n}`)
    assert.equal(on.grassLaysOn(MODEL_FLAG.physical, 0.05, reach), false, 'a plank')
  }
  // Moved by up to `d` any way off a plane of slope `t` along x: the drawn point stands off the
  // clipmap's height under it by `δ.y − t · δ.x`, never past the reach, which the normal's
  // direction reaches.
  const d = 0.15
  for (const t of [0, 0.3, 1, 2.5]) {
    const up = 1 / Math.hypot(1, t),
      n: V3 = [-t * up, up, 0]
    const reach = reachOf.grassLayReach([0, d], 0, n)
    let most = 0
    for (let k = 0; k < 400; k++) {
      const a = k * 2.399963,
        z = 1 - (2 * (k + 0.5)) / 400,
        r = Math.sqrt(1 - z * z),
        delta = [r * Math.cos(a) * d, z * d, r * Math.sin(a) * d]
      const off = delta[1]! - t * delta[0]!
      assert.ok(Math.abs(off) <= reach * (1 + 1e-6), `${off} past ${reach} at slope ${t}`)
      most = Math.max(most, Math.abs(off))
    }
    const along = n.map((c) => c * d)
    most = Math.max(most, Math.abs(along[1]! - t * along[0]!))
    assert.ok(Math.abs(most - reach) < 1e-6 * Math.max(1, reach), `${most} reaches ${reach}`)
  }
})
