// The box of the bent blades a view's push field keeps (`pushers.ts`), its pass run by the shader's
// twin (`pushField.fixture.ts`): a path stays in it while the half floats' sinking lags its wake;
// past it the field bends no blade; what it holds read bit for bit; its corners rounded outward to f32.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bentLag, roundOutward } from './pushers.ts'
import { pushBend } from './pushField.fixture.ts'
import { fromHalf, halfRound, toHalf } from '../../../../../../math/src/float/half.ts'
import { PUSH_FIELD_VIEW, PUSH_LIFE_SECONDS } from './pushWgsl.ts'
import { bench } from './pushersBench.fixture.ts'

/** A half float rounded toward zero: the device that truncates as it stores. The nearest half
 *  (`toHalf`), or the one a step nearer zero where the nearest lies past `x`. */
function towardZero16(x: number) {
  const bits = toHalf(x),
    r = fromHalf(bits)
  return Math.abs(r) <= Math.abs(x) ? r : fromHalf(bits - 1)
}

test("a path stays in the box of the bent blades as long as the half floats' sinking lags its wake", () => {
  // The field's half floats sink by whole steps of their precision, each component apart: at a
  // screen's 1/60 s, a step of 4.27 near 1 stored as 4, the age the blades read runs some 6 % slow;
  // a push across the axes, its smaller component a step or two a fall, slower still. A path laid
  // the frame before its box turns old is kept `wake + bentLag(wake)` more; its blades must lie in
  // the box for as long as they bend at all.
  const probe = 0.125,
    diagonal = (35 * Math.PI) / 180
  const cases: [wake: number, hz: number, angle: number][] = [
    [2, 60, 0],
    [5, 60, 0],
    [PUSH_LIFE_SECONDS, 60, 0],
    [1, 60, diagonal],
    [1, 240, diagonal],
  ]
  for (const [wake, hz, angle] of cases) {
    // The margin is the lag's, not a wake's more.
    assert.ok(bentLag(wake) < wake / 4)
    const dt = 1 / hz,
      vx = Math.cos(angle),
      vz = Math.sin(angle)
    for (const [name, store] of [
      ['to the nearest', halfRound],
      ['toward zero', towardZero16],
    ] as const) {
      const what = `${wake} s, ${hz} Hz, ${Math.round((angle * 180) / Math.PI)}°, ${name}`
      const b = bench(wake, store)
      const bend = [wake / 2, wake, 0.9, 0]
      // A walker 4 m off keeps the field alive, along x at 1 m/s.
      let x = -4
      const walk = () => [(x += dt), 0, 4, 0.3, 1, 0]
      b.frame(0, 0, dt, [walk()])
      // The frame before the box turns, a foot crossing the probe at 1 m/s along `angle`: the push
      // there lies along its way, whole.
      while (b.field.bentFor + 2 * dt < wake + bentLag(wake)) b.frame(0, 0, dt, [walk()])
      const foot = [probe + (vx * dt) / 2, 0, probe + (vz * dt) / 2, 0.3, vx, vz]
      b.frame(0, 0, dt, [walk(), foot])
      assert.ok(Math.hypot(...b.at(probe, probe)) > 0.9, `${what}: laid`)
      let t = 0
      for (; t < 2 * PUSH_LIFE_SECONDS; t += dt) {
        b.frame(0, 0, dt, [walk()])
        if (Math.hypot(...pushBend(b.at(probe, probe), bend)) === 0) break
        const box = b.field.bent
        assert.ok(
          box[0]! <= probe && probe <= box[2]! && box[1]! <= probe && probe <= box[3]!,
          `${what}: bent ${t.toFixed(3)} s after the step, out of the box ${Array.from(box)}`,
        )
      }
      assert.ok(t < 2 * PUSH_LIFE_SECONDS, `${what}: stands again`)
    }
  }
})

test('past the box the blades read, a texel wider than the bent box, the field bends no blade, now nor before', () => {
  // `pushAt` and `pushPrevAt` read no texel past the boxes the block holds (`bent` for the field
  // now, `bentThen` for the one the frame's motion reads): the bent box (`PushField.bent`) grown by
  // a texel — a read between texels takes the four about it —, rounded outward to `f32`. Past them
  // a texel the field still holds is older than the wake, so `pushBend` is none there: the read
  // skipped is the bend it would have made, exactly.
  const { bent, bentThen } = PUSH_FIELD_VIEW.at
  const inside = (box: Float32Array, at: number, x: number, z: number) =>
    x >= box[at]! && z >= box[at + 1]! && x <= box[at + 2]! && z <= box[at + 3]!
  let held = 0
  for (const [wake, hz, store] of [
    [1, 60, halfRound],
    [1, 60, towardZero16],
    [2.5, 90, towardZero16],
    [PUSH_LIFE_SECONDS, 24, halfRound],
  ] as const) {
    const b = bench(wake, store)
    const bend = [wake / 2, wake, 0.9, 0]
    const dt = 1 / hz
    // Two walkers zig-zagging, the eye drifting so the window moves under them; then they stop
    // and the wake sinks away.
    let t = 0
    for (let k = 0; t < 2.5 * wake + 1.5; k++) {
      t += dt
      const moving = t < wake + 1
      const ex = 0.7 * t
      const walkers = moving
        ? [
            [ex + 3 * Math.sin(t * 1.3), 0, 2 * Math.cos(t * 0.9), 0.4, 1.8, -1.1],
            [ex - 4 + 2 * t, 0, -3 + Math.sin(t * 2.1), 0.3, 2, 0.8],
          ]
        : []
      b.frame(ex, 0, dt, walkers)
      // Four looks a second over the window.
      if (k % Math.round(hz / 4)) continue
      const f = b.field.view.words.f
      for (let x = ex - 15.9; x < ex + 16; x += 0.431)
        for (let z = -15.9; z < 16; z += 0.517) {
          const fx = Math.fround(x),
            fz = Math.fround(z)
          if (!inside(f, bent, fx, fz)) {
            const push = b.at(fx, fz)
            if (push[0] !== 0 || push[1] !== 0) held++
            assert.deepEqual(pushBend(push, bend).map(Math.abs), [0, 0], `now ${fx}, ${fz}`)
          }
          if (!inside(f, bentThen, fx, fz))
            assert.deepEqual(
              pushBend(b.before(fx, fz), bend).map(Math.abs),
              [0, 0],
              `before ${fx}, ${fz}`,
            )
        }
    }
  }
  // The field held a push past the box, which bent no blade: the boxes cut reads, not bends.
  assert.ok(held > 50, `${held} reads past the box held a push`)
})

test('a wake grown while a body walks reads, in the box, what the field holds past it: bit for bit, now and before', () => {
  // Under a short wake, the box lets old paths go; the wake grown (a variety's trample, its
  // stiffness, made longer in the editor), the blades on those paths, younger than the new wake,
  // lie down again. The boxes must read them as a read with no box would.
  const { bent, bentThen } = PUSH_FIELD_VIEW.at
  const inside = (box: Float32Array, at: number, x: number, z: number) =>
    x >= box[at]! && z >= box[at + 1]! && x <= box[at + 2]! && z <= box[at + 3]!
  // Reads past the box the short wake let go that the long one bends: the case at stake met.
  let regrown = 0
  for (const [short, long, hz] of [
    [1, 6, 60],
    [0.5, 3, 90],
    [2, PUSH_LIFE_SECONDS, 30],
  ] as const) {
    const b = bench(short, halfRound),
      dt = 1 / hz
    let wake: number = short,
      t = 0
    for (let k = 0; t < 4 * short + 2.5 * long + 2; k++) {
      t += dt
      // Grown while the body walks, after the short wake let paths go.
      if (wake === short && t >= 4 * short) b.setWake((wake = long))
      const moving = t < 4 * short + long
      const walkers = moving ? [[6 * Math.sin(t * 0.7), 0, 5 * Math.cos(t * 0.5), 0.4, 2, 1]] : []
      b.frame(0, 0, dt, walkers)
      if (wake === short || k % Math.round(hz / 5)) continue
      const bend = [wake / 2, wake, 0.9, 0]
      const f = b.field.view.words.f
      for (let x = -15.9; x < 16; x += 0.431)
        for (let z = -15.9; z < 16; z += 0.517) {
          const fx = Math.fround(x),
            fz = Math.fround(z)
          const now = pushBend(b.at(fx, fz), bend),
            then = pushBend(b.before(fx, fz), bend)
          const shortNow = pushBend(b.at(fx, fz), [short / 2, short, 0.9, 0])
          if ((now[0] !== 0 || now[1] !== 0) && shortNow[0] === 0 && shortNow[1] === 0) regrown++
          if (!inside(f, bent, fx, fz)) {
            assert.deepEqual(
              now.map(Math.abs),
              [0, 0],
              `${short} → ${long} s, ${t.toFixed(2)} s: now ${fx}, ${fz}`,
            )
          }
          if (!inside(f, bentThen, fx, fz))
            assert.deepEqual(
              then.map(Math.abs),
              [0, 0],
              `${short} → ${long} s, ${t.toFixed(2)} s: before ${fx}, ${fz}`,
            )
        }
    }
  }
  assert.ok(regrown > 50, `${regrown} reads bent by the long wake alone`)
})

test('the box is rounded outward to f32 at each corner, to the bit', () => {
  const words = new Float32Array(1),
    bits = new Uint32Array(words.buffer)
  const outward = (x: number, up: boolean) => {
    roundOutward(words, bits, 0, x, up)
    return words[0]!
  }
  // A greatest corner at 0.35, the nearest f32 0.3499999940 within: the next float up.
  assert.ok(Math.fround(0.35) < 0.35)
  assert.ok(outward(0.35, true) > 0.35)
  assert.equal(bits[0], new Uint32Array(Float32Array.of(0.35).buffer)[0]! + 1)
  // A least corner at 0.6, the nearest f32 0.6000000238 within: the next float down.
  assert.ok(Math.fround(0.6) > 0.6)
  assert.ok(outward(0.6, false) < 0.6)
  assert.equal(bits[0], new Uint32Array(Float32Array.of(0.6).buffer)[0]! - 1)
  // Rounded outward already, or exact: the nearest kept.
  assert.equal(outward(0.35, false), Math.fround(0.35))
  assert.equal(outward(0.6, true), Math.fround(0.6))
  assert.equal(outward(0.25, true), 0.25)
  // Below zero, the same corners mirrored.
  assert.equal(outward(-0.35, true), Math.fround(-0.35))
  assert.ok(outward(-0.35, false) < -0.35)
  assert.equal(outward(-0.6, false), Math.fround(-0.6))
  assert.ok(outward(-0.6, true) > -0.6)
  // A tiny value the f32 rounds to zero: the least float past it on its side, or zero kept.
  assert.equal(outward(1e-50, true), 2 ** -149)
  assert.equal(outward(1e-50, false), 0)
  assert.equal(outward(-1e-50, false), -(2 ** -149))
  assert.ok(outward(-1e-50, true) === 0, 'zero, its sign aside')
})
