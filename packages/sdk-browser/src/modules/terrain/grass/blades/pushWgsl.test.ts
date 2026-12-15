// The push field a shader reads and writes (`pushWgsl.ts`): the shipped text run as the shaders run
// it (`shaderRun`) against its TypeScript twin (`pushField.fixture.ts`) — the deposit, the read
// across the torus' seam, the bend —, and the blocks' layouts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pushDeposit, pushRead, pushTexels, texelOf } from './pushField.fixture.ts'
import {
  MAX_PUSHERS,
  PUSH_FIELD_SIDE,
  PUSH_FIELD_VIEW,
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

test("the blocks' layouts: the blades' two origins and flags, the pass's head then two vec4f a pusher", () => {
  assert.equal(PUSH_FIELD_VIEW.words, 8)
  assert.deepEqual(PUSH_UPDATE.at, {
    origins: 0,
    decay: 4,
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
    pushView: { origins: [-37, 250, 5, -3], live: [1, 1, 0, 0] },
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
})

test("a blade's bend: the push's length raised to 1 + 2·stiffness, none for none", () => {
  const shader = shaderRun<{ pushBend(push: V2, stiffness: number): V2 }>(
    wgslModule(pushBendWgsl),
    ['pushBend'],
    {},
  )
  assert.deepEqual(shader.pushBend([0, 0], 0.5), [0, 0])
  for (const stiffness of [0, 0.5, 1]) {
    const push: V2 = [0.3, -0.4],
      bent = shader.pushBend(push, stiffness)
    const length = 0.5 ** (1 + 2 * stiffness)
    assert.ok(Math.abs(Math.hypot(...bent) - length) < 1e-6, `${stiffness}`)
    assert.ok(Math.abs(bent[0] * push[1] - bent[1] * push[0]) < 1e-9, 'along the push')
  }
})
