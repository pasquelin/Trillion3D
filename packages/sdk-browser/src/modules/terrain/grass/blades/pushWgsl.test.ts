// The push field a shader reads and writes (`pushWgsl.ts`): the shipped text run as the shaders run
// it (`shaderRun`) against its TypeScript twin (`pushField.fixture.ts`) — the deposit, the read
// across the torus' seam, the bend —, and the blocks' layouts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pushBend, pushDeposit, pushRead, pushTexels, texelOf } from './pushField.fixture.ts'
import {
  MAX_PUSHERS,
  PUSH_FIELD_SIDE,
  PUSH_FIELD_VIEW,
  PUSH_LIFE_SECONDS,
  PUSH_UPDATE,
  pushAtWgsl,
  pushBendWgsl,
  pushDepositWgsl,
  pushFieldBindings,
  pushPrevAtWgsl,
} from './pushWgsl.ts'

type V2 = [number, number]
const near = (a: readonly number[], b: readonly number[], tolerance = 1e-5) =>
  a.every((x, k) => Math.abs(x - b[k]) <= tolerance)

test("the blocks' layouts: the blades' two origins, flags and boxes, the pass's head then two vec4f a pusher", () => {
  assert.deepEqual(PUSH_FIELD_VIEW.at, { origins: 0, live: 4, bent: 8, bentThen: 12 })
  assert.equal(PUSH_FIELD_VIEW.words, 16)
  assert.deepEqual(PUSH_UPDATE.at, {
    origins: 0,
    fall: 4,
    seconds: 5,
    count: 6,
    carry: 7,
    pushers: 8,
  })
  assert.equal(PUSH_UPDATE.words, 8 + 8 * MAX_PUSHERS)
})

test('the shader and its twin deposit the same push, ahead, beside, behind and past a pusher', () => {
  const shader = shaderRun<{
    pushDeposit(v: V2, q: V2, pusher: number[], velocity: V2, seconds: number): V2
  }>(wgslModule(pushDepositWgsl), ['pushDeposit'], {})
  const pusher = [4, 4, 0.6, 0] as const
  for (const velocity of [
    [0, 0],
    [3, 0],
    [0.4, -0.3],
    [-12, 7],
  ] as V2[])
    for (const seconds of [0, 1 / 60, 0.2])
      for (let qx = 2.5; qx <= 5.5; qx += 0.25)
        for (let qz = 2.5; qz <= 5.5; qz += 0.25)
          for (const v of [
            [0, 0],
            [0.1, -0.05],
            [0.9, 0.2],
          ] as V2[]) {
            const q: V2 = [qx, qz]
            const got = shader.pushDeposit(v, q, [...pusher], velocity, seconds)
            const want = pushDeposit(v, q, [pusher[0], pusher[1], pusher[2]], velocity, seconds)
            assert.ok(near(got, want), `${got} ≠ ${want} at ${q}, ${velocity}, ${seconds}`)
            assert.ok(Math.hypot(...got) <= 1 + 1e-9, 'a push is at most 1')
          }
})

test('the shader reads the field as its twin does, bilinear across the seam, faded at the edge', () => {
  const field = pushTexels()
  // A pattern over every texel, so a wrong texel or weight shows.
  for (let k = 0; k < field.length; k++) field[k] = Math.sin(k * 0.37) * 0.5
  const texture = {
    load: ([x, y]: number[]) => {
      const at = texelOf(x, y)
      return [field[at], field[at + 1], 0, 0]
    },
  }
  const scope = {
    textureLoad: (t: typeof texture, c: number[]) => t.load(c),
    pushView: {
      origins: [-37, 250, 5, -3],
      live: [1, 1, 0, 0],
      bent: [-1e9, -1e9, 1e9, 1e9],
      bentThen: [-1e9, -1e9, 1e9, 1e9],
    },
    pushNow: texture,
    pushThen: texture,
  }
  const shader = shaderRun<{ pushAt(p: V2): V2; pushPrevAt(p: V2): V2 }>(
    wgslModule(pushFieldBindings(1), pushAtWgsl, pushPrevAtWgsl),
    ['pushAt', 'pushPrevAt'],
    scope,
  )
  const origin = [-37, 250] as const,
    before = [5, -3] as const
  let inside = 0
  for (let x = -12; x <= 26; x += 0.73)
    for (let z = 58; z <= 96; z += 0.61) {
      const want = pushRead(field, origin, x, z)
      assert.ok(near(shader.pushAt([x, z]), want), `now at ${x}, ${z}`)
      assert.ok(
        near(shader.pushPrevAt([x, z]), pushRead(field, before, x, z)),
        `before at ${x}, ${z}`,
      )
      if (want[0] !== 0) inside++
    }
  assert.ok(inside > 100, 'the window is read where it lies')
  // Its cells' window: the cell before its least, and past its last, read none.
  assert.deepEqual(pushRead(field, origin, -37 * 0.25 - 0.1, 250 * 0.25 + 4), [0, 0])
  assert.deepEqual(
    pushRead(field, origin, (-37 + PUSH_FIELD_SIDE) * 0.25 + 0.1, 250 * 0.25 + 4),
    [0, 0],
  )
  scope.pushView.live = [0, 0, 0, 0]
  const off = shaderRun<{ pushAt(p: V2): V2 }>(
    wgslModule(pushFieldBindings(1), pushAtWgsl),
    ['pushAt'],
    { ...scope },
  )
  assert.deepEqual(off.pushAt([0, 70]), [0, 0], 'a field all upright reads no texel')
  // Past the boxes the field bends (`bent`, `bentThen`, edges held), no texel is read.
  let loads = 0
  const counted = {
    ...scope,
    textureLoad: (t: typeof texture, c: number[]) => (loads++, t.load(c)),
    pushView: {
      origins: [-37, 250, -37, 250],
      live: [1, 1, 0, 0],
      bent: [-5, 70, 10, 80],
      bentThen: [0, 75, 20, 90],
    },
  }
  const boxed = shaderRun<{ pushAt(p: V2): V2; pushPrevAt(p: V2): V2 }>(
    wgslModule(pushFieldBindings(1), pushAtWgsl, pushPrevAtWgsl),
    ['pushAt', 'pushPrevAt'],
    counted,
  )
  for (const [p, now, then] of [
    [[-5, 70], true, false],
    [[10, 80], true, true],
    [[-5.01, 75], false, false],
    [[0, 80.01], false, true],
    [[20.01, 85], false, false],
  ] as [V2, boolean, boolean][]) {
    loads = 0
    const a = boxed.pushAt(p)
    assert.equal(loads, now ? 4 : 0, `now at ${p}`)
    assert.deepEqual(a, now ? pushRead(field, origin, ...p) : [0, 0])
    loads = 0
    const b = boxed.pushPrevAt(p)
    assert.equal(loads, then ? 4 : 0, `before at ${p}`)
    assert.deepEqual(b, then ? pushRead(field, origin, ...p) : [0, 0])
  }
})

test("a blade's bend: laid along the push while fresh, standing back up smoothly as it sinks, none for none", () => {
  const shader = shaderRun<{ pushBend(push: V2, trample: number[]): V2 }>(
    wgslModule(pushBendWgsl),
    ['pushBend'],
    {},
  )
  const trample = [2.5, 5, 0.9, 0]
  assert.deepEqual(shader.pushBend([0, 0], trample), [0, 0])
  const along: V2 = [0.6, -0.8]
  /** The push `t` seconds after a step, along `along`. */
  const after = (t: number): V2 => {
    const l = 1 - t / PUSH_LIFE_SECONDS
    return [along[0] * l, along[1] * l]
  }
  let last = Infinity
  for (let t = 0; t <= PUSH_LIFE_SECONDS; t += 0.25) {
    const push = after(t),
      got = shader.pushBend(push, trample),
      want = pushBend(push, trample),
      bend = Math.hypot(...got)
    assert.ok(near(got, want), `${got} ≠ ${want} at ${t} s`)
    assert.ok(Math.abs(got[0] * along[1] - got[1] * along[0]) < 1e-9, 'along the push')
    if (t <= 2.5) assert.ok(Math.abs(bend - 0.9) < 1e-6, `laid at ${t} s`)
    if (t >= 5) assert.ok(bend < 1e-9, `upright at ${t} s`)
    assert.ok(bend <= last + 1e-9, `never rising, at ${t} s`)
    last = bend
  }
})
