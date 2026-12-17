// A view's push field over frames (`pushers.ts`), its pass run by the shader's twin
// (`pushField.fixture.ts`) on the words the frame wrote: sunk by the world's clock however the
// frames cut it, leaving a wake that stands back up, still while paused, bent along the motion and
// bounded, following the eye on its torus, and drawn only where something changes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { bentLag, ensurePushField, roundOutward, stepPushField, type PushField } from './pushers.ts'
import { pushBend, pushRead, pushTexels, pushUpdate } from './pushField.fixture.ts'
import { bladeTrample } from './blade.ts'
import { fromHalf, halfRound, toHalf } from '../../../../../../math/src/float/half.ts'
import { GRASS_BLADE_DEFAULTS } from '../varietyDefaults.ts'
import {
  MAX_PUSHERS,
  PUSH_FIELD_SIDE,
  PUSH_FIELD_TEXEL,
  PUSH_FIELD_VIEW,
  PUSH_FALL_STEP,
  PUSH_LIFE_SECONDS,
  PUSH_UPDATE,
} from './pushWgsl.ts'

/** A field on the tests' device, and its two textures' texels as the twin draws them, each texel
 *  stored as `store` says (the device's half floats; as computed by default), the view's blades
 *  standing again `wake` seconds after a step. */
function bench(wake = PUSH_LIFE_SECONDS, store?: (x: number) => number) {
  const fake = fakeDevice()
  const field = ensurePushField(fake.device as unknown as GPUDevice, { viewKey: {} })
  const texels = [pushTexels(), pushTexels()] as const
  // The world's time and the view's counted image, one more each frame; a first image stepped.
  const clock = { time: 0, image: 0 }
  stepPushField(field, [0, 0, 0], clock, new Float32Array(6), 0, true)
  let passes = 0
  /** The view's wake from the next frame on: a variety's trample changed in the editor. */
  const setWake = (seconds: number) => (wake = seconds)
  /** One frame: the eye at `(x, z)`, `seconds` after the last, `pushers` as `[x, y, z, r, vx, vz]`. */
  const frame = (x: number, z: number, seconds: number, pushers: number[][] = [], ready = true) => {
    const list = new Float32Array(Math.max(pushers.length, 1) * 6)
    pushers.forEach((p, k) => list.set(p, k * 6))
    clock.time += seconds
    clock.image++
    const drawn = stepPushField(field, [x, 0, z], clock, list, pushers.length, ready, wake)
    assert.equal(drawn, field.drawn)
    if (drawn) {
      passes++
      runPass(field, texels)
      if (store) {
        const t = texels[field.now]
        for (let k = 0; k < t.length; k++) t[k] = store(t[k]!)
      }
    }
    return drawn
  }
  /** The push read at `(x, z)`, now and as the frame before drew it, as `pushAt` and `pushPrevAt`
   *  read it: none where the block says the field is all upright. */
  const live = PUSH_FIELD_VIEW.at.live
  const at = (x: number, z: number) =>
    field.view.words.i[live] === 0
      ? [0, 0]
      : pushRead(texels[field.now], [field.origin[0], field.origin[1]], x, z)
  const before = (x: number, z: number) =>
    field.view.words.i[live + 1] === 0
      ? [0, 0]
      : pushRead(texels[field.then], [field.before[0], field.before[1]], x, z)
  return { field, frame, at, before, passes: () => passes, fake, clock, setWake }
}

/** The pass, as the device runs it on the words `stepPushField` wrote. */
function runPass(field: PushField, texels: readonly [Float64Array, Float64Array]) {
  const { f, i: n } = field.update.words,
    { at } = PUSH_UPDATE
  const pushers: number[][] = []
  for (let k = 0; k < n[at.count]; k++) {
    const w = at.pushers + 8 * k
    pushers.push([f[w], f[w + 1], f[w + 2], f[w + 4], f[w + 5]])
  }
  pushUpdate(
    texels[field.then],
    texels[field.now],
    [n[at.origins], n[at.origins + 1]],
    [n[at.origins + 2], n[at.origins + 3]],
    f[at.fall],
    f[at.seconds],
    pushers,
    n[at.carry] !== 0,
  )
}

const length = (v: number[]) => Math.hypot(v[0], v[1])

/** The wake of a variety at its defaults (`bladeTrample`). */
const trample = new Float32Array(4)
bladeTrample(trample, 0, GRASS_BLADE_DEFAULTS.blades)

test('the field sinks by t / PUSH_LIFE_SECONDS of the world’s clock, however the frames cut it', () => {
  const one = bench(),
    ten = bench()
  for (const b of [one, ten]) b.frame(0, 0, 0.1, [[0.3, 0, 0.3, 0.6, 0, 0]])
  const start = length(one.at(0.625, 0.375))
  assert.ok(start > 0.5)
  one.frame(0, 0, 1)
  for (let k = 0; k < 10; k++) ten.frame(0, 0, 0.1)
  // At a texel's centre, its length read whole.
  const want = start - 1 / PUSH_LIFE_SECONDS
  assert.ok(Math.abs(length(one.at(0.625, 0.375)) - want) < 1e-6, 'one frame of a second')
  assert.ok(Math.abs(length(ten.at(0.625, 0.375)) - want) < 1e-5, 'ten frames of a tenth')
  assert.ok(Math.abs(one.field.update.words.f[PUSH_UPDATE.at.fall] - 1 / PUSH_LIFE_SECONDS) < 1e-7)
})

test('frames too short to sink a half float gather their seconds: the field sinks as one frame does', () => {
  const fast = bench(),
    one = bench()
  for (const b of [fast, one]) b.frame(0, 0, 0.1, [[0.3, 0, 0.3, 0.6, 0, 0]])
  const step = (PUSH_FALL_STEP * PUSH_LIFE_SECONDS) / 4
  const passes = fast.passes()
  for (let k = 0; k < 3; k++) {
    assert.equal(fast.frame(0, 0, step), false, 'gathered, not drawn')
    assert.equal(fast.field.live, true, 'living all the same')
  }
  assert.equal(fast.passes(), passes)
  assert.equal(fast.frame(0, 0, step), true, 'drawn once they sink it by a step')
  assert.ok(Math.abs(fast.field.update.words.f[PUSH_UPDATE.at.fall] - PUSH_FALL_STEP) < 1e-7)
  one.frame(0, 0, 4 * step)
  assert.ok(Math.abs(length(fast.at(0.625, 0.375)) - length(one.at(0.625, 0.375))) < 1e-6)
})

test('paused, nothing moves: no pass, no push taken, the field read the same now and before', () => {
  const b = bench()
  b.frame(0, 0, 0.1, [[0, 0, 0, 0.8, 2, 0]])
  const held = b.at(0.2, 0.1),
    passes = b.passes(),
    writes = b.fake.writes.length
  for (let k = 0; k < 20; k++)
    assert.equal(b.frame(0.01, 0, 0, [[3, 0, 3, 1, 5, 5]]), false, 'a paused frame draws nothing')
  assert.equal(b.passes(), passes)
  assert.deepEqual(b.at(0.2, 0.1), held)
  assert.deepEqual(b.before(0.2, 0.1), held, 'no motion while paused')
  assert.equal(b.field.then, b.field.now)
  assert.ok(b.fake.writes.length <= writes + 1, 'the blocks written once at most')
  assert.deepEqual(b.at(3, 3), [0, 0], 'the pusher of a paused world pushes nothing')
})

test('a moving pusher bends the blades along its motion and away from its path, at most 1', () => {
  const b = bench()
  // Along +x at 3 m/s, a frame of a tenth: its path from x = 1.7 to 2.
  b.frame(0, 0, 0.1, [[2, 0, 0, 0.5, 3, 0]])
  let touched = 0
  for (let x = 1; x <= 3; x += 0.05)
    for (let z = -1; z <= 1; z += 0.05) {
      const v = b.at(x, z)
      assert.ok(length(v) <= 1 + 1e-3, `bounded at ${x}, ${z}`)
      if (length(v) < 0.05) continue
      touched++
      assert.ok(v[0] > 0, `along the motion at ${x}, ${z}: ${v}`)
      if (Math.abs(z) > 0.15) assert.ok(Math.sign(v[1]) === Math.sign(z), `away at ${x}, ${z}`)
    }
  assert.ok(touched > 50)
  assert.deepEqual(b.at(1, 0.8), [0, 0], 'none past its reach')
  // The path between the frames is pushed as a whole, not its end alone.
  assert.ok(length(b.at(1.75, 0)) > 0.5)
})

test('the capsule sweeps the way between two frames: one frame or two lay the same trail', () => {
  const one = bench(),
    two = bench()
  one.frame(0, 0, 0.2, [[2, 0, 0, 0.4, 5, 0]])
  two.frame(0, 0, 0.1, [[1.5, 0, 0, 0.4, 5, 0]])
  two.frame(0, 0, 0.1, [[2, 0, 0, 0.4, 5, 0]])
  for (let x = 0.5; x <= 2.5; x += 0.1)
    for (let z = -0.5; z <= 0.5; z += 0.1) {
      const a = one.at(x, z),
        c = two.at(x, z)
      if (length(a) > 0.1) assert.ok(length(c) > 0.05, `the same blades at ${x}, ${z}`)
      if (length(c) > 0.1) assert.ok(length(a) > 0.05, `the same blades at ${x}, ${z}`)
      // Within the tenth's relaxation of the first half.
      assert.ok(Math.abs(length(a) - length(c)) < 0.05, `${a} ≈ ${c} at ${x}, ${z}`)
    }
})

test('the window follows the eye on its torus: a push stays where it was laid, the cells entering upright', () => {
  const b = bench()
  b.frame(0, 0, 0.1, [[5, 0, 5, 1, 0, 0]])
  const laid = b.at(5.4, 5.2)
  assert.ok(length(laid) > 0.3)
  // The eye walks 9 m along x and 4 m along z, in steps that cross many cells.
  for (let k = 1; k <= 30; k++) b.frame(k * 0.3, k * 0.1333, 1e-9)
  assert.equal(b.field.origin[0], Math.floor(9 / PUSH_FIELD_TEXEL) - 64)
  assert.ok(Math.abs(length(b.at(5.4, 5.2)) - length(laid)) < 1e-6, 'the push where it was laid')
  // The cells that entered held the cells 32 m away before: upright now.
  for (let x = 20; x < 24.5; x += 0.5) assert.deepEqual(b.at(x, 5.2), [0, 0], `entered at ${x}`)
  // Gone past the window and back: the push left with its cells.
  b.frame(60, 0, 1e-9)
  b.frame(0, 0, 1e-9)
  assert.deepEqual(b.at(5.4, 5.2), [0, 0])
})

test('a field all upright draws no pass and follows the eye at once; a field relaxed goes upright', () => {
  const b = bench()
  for (let k = 0; k < 5; k++) assert.equal(b.frame(k * 7, 0, 1 / 60), false)
  assert.equal(b.passes(), 0)
  assert.equal(b.field.origin[0], Math.floor(28 / PUSH_FIELD_TEXEL) - 64)
  b.frame(28, 0, 1 / 60, [[28, 0, 0, 1, 1, 0]])
  assert.equal(b.passes(), 1)
  // Long enough for every push to sink under the floor: the passes stop.
  for (let k = 0; k < 40; k++) b.frame(28, 0, 1)
  const passes = b.passes()
  assert.equal(b.frame(28, 0, 1), false)
  assert.equal(b.passes(), passes)
  assert.equal(b.field.bound, 0)
  assert.deepEqual(b.at(28, 0), [0, 0])
})

test('a frame takes MAX_PUSHERS pushers at most', () => {
  const b = bench()
  const many = Array.from({ length: MAX_PUSHERS + 10 }, (_, k) => [k * 0.3 - 10, 0, 3, 0.2, 0, 0])
  b.frame(0, 0, 0.1, many)
  assert.equal(b.field.update.words.i[PUSH_UPDATE.at.count], MAX_PUSHERS)
})

test('a frame whose pass is not compiled draws nothing and turns nothing: the field as the frame before left it', () => {
  const b = bench()
  b.frame(0, 0, 0.1, [[0, 0, 0, 0.8, 2, 0]])
  const held = b.at(0.2, 0.1),
    now = b.field.now
  assert.ok(length(held) > 0.3)
  // The pipeline not ready: a pusher, the clock running, the eye moved two cells.
  assert.equal(b.frame(0.2, 0, 0.1, [[3, 0, 3, 1, 5, 5]], false), false)
  assert.equal(b.field.now, now, 'no texture turned')
  assert.equal(b.field.then, b.field.now)
  assert.deepEqual(b.at(0.2, 0.1), held, 'the push where the frame before left it')
  assert.deepEqual(b.before(0.2, 0.1), held, 'no motion read')
  // Ready again: it relaxes on from there.
  assert.equal(b.frame(0.2, 0, 0.1, [], true), true)
  assert.ok(length(b.at(0.2, 0.1)) < length(held))
})

test('a field made on another device lets the old one go at once: that device runs nothing more', () => {
  const one = fakeDevice(),
    two = fakeDevice(),
    gpu = { viewKey: {} }
  const first = ensurePushField(one.device as unknown as GPUDevice, gpu)
  ensurePushField(two.device as unknown as GPUDevice, gpu)
  for (const resource of [...first.textures, first.view.buffer, first.update.buffer])
    assert.ok(one.destroyed.includes(resource as never), `${resource.label} destroyed at once`)
})

test('a pass leaves a wake: the blades stay laid down some 2.5 s, then stand back up, under a tenth by 4 to 6 s', () => {
  const b = bench()
  // A walker's foot, 0.3 m about its centre, along +x at 1.5 m/s over the blade at (0.125, 0.125).
  const r = 0.3,
    speed = 1.5,
    dt = 1 / 30,
    probe = 0.125
  let x = -2,
    left = -1
  const bends: number[] = []
  for (let frame = 0; bends.length < 7; frame++) {
    x += speed * dt
    b.frame(0, 0, dt, [[x, 0, probe, r, speed, 0]])
    if (left < 0 && x - probe >= r) left = frame
    if (left >= 0 && (frame - left) % 30 === 0)
      bends.push(Math.hypot(...pushBend(b.at(probe, probe), trample)) * 90)
  }
  const shown = bends.map((d, t) => `${t} s: ${d.toFixed(1)}°`).join(', ')
  // Laid down as far as the variety lies (`trampleDepth`, a quarter turn flat) within the hold.
  const lies = trample[2]! * 90
  for (let t = 0; t <= 2; t++)
    assert.ok(bends[t]! >= 0.99 * lies, `laid down ${lies}° at ${t} s — ${shown}`)
  for (let t = 1; t <= 6; t++) assert.ok(bends[t] <= bends[t - 1] + 1e-9, `never rising — ${shown}`)
  assert.ok(bends[3] >= 0.25 * bends[0], `still a wake at 3 s — ${shown}`)
  assert.ok(bends[4] >= 0.02 * bends[0], `standing up, not yet upright, at 4 s — ${shown}`)
  assert.ok(bends[5] < 0.1 * bends[0], `under a tenth by 5 s — ${shown}`)
  assert.ok(bends[6] < 0.1 * bends[0], `under a tenth at 6 s — ${shown}`)
})

test('a view whose blades lie down under no step takes no pusher: no wake to keep', () => {
  const b = bench()
  const list = new Float32Array([0, 0, 0, 0.8, 2, 0])
  const clock = { time: b.clock.time + 0.1, image: b.clock.image + 1 }
  assert.equal(stepPushField(b.field, [0, 0, 0], clock, list, 1, true, 0), false)
  assert.equal(b.field.bound, 0)
  assert.equal(b.field.live, false)
})

test('the box of the bent blades keeps to the window and to the wake: a long walk holds it bounded', () => {
  const { field, frame } = bench()
  // A body walks 200 m along x at 2 m/s, the eye following it: the box never spans more than the
  // field's window, nor the way walked over the wake's seconds.
  const side = PUSH_FIELD_SIDE * PUSH_FIELD_TEXEL
  let x = 0
  for (let k = 0; k < 6000; k++) {
    x += 2 / 60
    frame(x, 0, 1 / 60, [[x, 0.3, 0, 0.5, 2, 0]])
    assert.ok(field.bent[2]! - field.bent[0]! <= side, `${k}: ${Array.from(field.bent)}`)
    const w = field.origin[0]! * PUSH_FIELD_TEXEL
    assert.ok(field.bent[0]! >= w && field.bent[2]! <= w + side, `${k}: within the window`)
  }
  // Stopped: once the wake's seconds pass and their lag (`bentLag`), twice — the box's two
  // halves —, the box holds the body's place alone.
  const held = 2 * (PUSH_LIFE_SECONDS + bentLag(PUSH_LIFE_SECONDS))
  for (let k = 0; k < 60 * held + 1; k++) frame(x, 0, 1 / 60, [[x, 0.3, 0, 0.5, 0, 0]])
  assert.ok(field.bent[2]! - field.bent[0]! <= 1.01, `${Array.from(field.bent)}: the body alone`)
})

test('a body past the window along z alone bends no blade the box holds: empty, read along x', () => {
  const { field, frame } = bench()
  // The eye at the origin; the body within the window along x, a metre past its edge along z.
  const edge = (field.origin[1]! + PUSH_FIELD_SIDE) * PUSH_FIELD_TEXEL
  frame(0, 0, 1 / 60, [[0, 0.3, edge + 1, 0.5, 2, 0]])
  assert.ok(field.bent[0]! > field.bent[2]!, `${Array.from(field.bent)}: empty`)
})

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
