// The wind a shader reads (`windWgsl.ts`): the shipped text run as the shaders run it (`shaderRun`)
// against its TypeScript twin (`windAt.fixture.ts`), the uniform's layout, and a wind continuous
// in space and in time.
import test from 'node:test'
import assert from 'node:assert/strict'

import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { WIND_RULES } from '../../../../sdk-core/src/contracts/windOptions.ts'
import { rand3dPcg16 } from '../../materials/graph/noiseHash.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { F32_SCOPE } from '../../materials/texture/shaderRunF32.fixture.ts'
import { WorldWind } from './gusts.ts'
import { windAt, windStateOf, type WindStateValues } from './windAt.fixture.ts'
import { WIND, WIND_AT_WGSL, WIND_PERIOD, WIND_STATE, WIND_WGSL } from './windWgsl.ts'

const shader = shaderRun<{ windAt(p: number[], s: WindStateValues): number[] }>(
  wgslModule(WIND_AT_WGSL),
  ['windAt'],
  { rand3dPcg16 },
)

const STATE: WindStateValues = {
  direction: [0.6, 0.8],
  offset: [3.25, 250.5],
  speed: 4,
  gust: 0.7,
  gustStrength: 0.5,
  invScale: 1 / 12,
}

test("the uniform's layout: two states of eight words, each on a 16-byte boundary", () => {
  assert.equal(WIND_STATE.words, 8)
  assert.deepEqual(WIND.at, { now: 0, prev: 8 })
  assert.equal(WIND.words, 16)
  const text = wgslModule(WIND_WGSL)
  assert.match(text, /struct WindState\{direction:vec2f,offset:vec2f,speed:f32,gust:f32,/)
  assert.match(text, /struct Wind\{now:WindState,prev:WindState,\}/)
})

test('the shader and its twin read the same wind at every point, negative cells and wraps among them', () => {
  for (const p of [
    [0, 0],
    [17.3, -4.1],
    [-250.75, 3009.5],
    [1e4, -1e4],
    [0.5, 12 * WIND_PERIOD + 0.5],
  ] as const) {
    const ran = shader.windAt([...p], STATE),
      twin = windAt(p, STATE)
    for (let k = 0; k < 2; k++)
      assert.ok(Math.abs(ran[k]! - twin[k]!) < 1e-12, `${p}: ${ran} ${twin}`)
  }
})

test('the wind blows along its direction, within half and one and a half times its gusty speed', () => {
  const most = STATE.speed * (1 + STATE.gustStrength * STATE.gust)
  for (let x = -40; x < 40; x += 3.7) {
    const [u, v] = windAt([x, x * 0.3], STATE)
    assert.ok(Math.abs(u * STATE.direction[1] - v * STATE.direction[0]) < 1e-12, 'along it')
    const speed = Math.hypot(u, v)
    assert.ok(speed >= most * 0.5 - 1e-9 && speed <= most * 1.5 + 1e-9, `${speed}`)
  }
})

test('the noise repeats with the lattice period, so the drift wraps with no jump', () => {
  const wrapped = {
    ...STATE,
    offset: [STATE.offset[0] - WIND_PERIOD, STATE.offset[1]] as [number, number],
  }
  for (const p of [
    [3, 4],
    [-90, 12.5],
  ] as const)
    assert.deepEqual(windAt(p, wrapped), windAt(p, STATE))
})

test('the wind at a point is continuous in time: small steps move it a little, a wrap of the drift none', () => {
  const settings = { ...resolveSettings(WIND_RULES, {}), windGustFrequency: 1, windScale: 2 }
  const wind = new WorldWind(9),
    words = new Float32Array(WIND.words)
  const p = [5.5, -3.25] as const
  const step = 1 / 240
  let before: [number, number] | undefined
  let largest = 0
  // 3 m/s over 2 m cells: the drift crosses the 256-cell period after about 171 s.
  for (let k = 0; k < 240 * 200; k++) {
    wind.advance(settings, { seconds: step })
    wind.write(words)
    const now = windAt(p, windStateOf(words, 'now'))
    if (before) largest = Math.max(largest, Math.hypot(now[0] - before[0], now[1] - before[1]))
    before = now
  }
  // The swirls move by at most their noise's steepest slope times the drift of a step, the gusts by
  // their steepest rise: a jump would be a sizable share of the 3 m/s.
  assert.ok(largest < 0.1, `largest change in a step ${largest} m/s`)
})

test('a still wind reads no swirl and answers to the bit what the whole product did', () => {
  // `windAt` in binary32 (`F32_SCOPE`), its hash counted: at speed ±0 the product
  // `speed · (1 + gustStrength · gust) · (1 + swirl)` is a zero of the speed's sign — the gust's
  // factor is at least 1 (`windGustStrength` and the gust from 0 to 1), the swirl's from a half to
  // one and a half —, so `direction · speed` is the same word in each component, its sign too.
  let hashes = 0
  const counted = shaderRun<{ windAt(p: number[], s: WindStateValues): number[] }>(
    wgslModule(WIND_AT_WGSL),
    ['windAt'],
    {
      ...F32_SCOPE,
      rand3dPcg16: (p: number[]) => {
        hashes++
        return rand3dPcg16(p)
      },
    },
  )
  const f = Math.fround
  for (const speed of [0, -0])
    for (const direction of [
      [0.6, 0.8],
      [-0.6, 0.8],
      [0.6, -0.8],
      [-1, 0],
      [0, -1],
    ] as [number, number][])
      for (const gust of [0, 0.4, 1])
        for (const p of [
          [0, 0],
          [-250.75, 3009.5],
        ]) {
          const s = { ...STATE, direction, speed, gust, gustStrength: gust }
          // Any swirl's factor from a half to one and a half: three quarters.
          const product = f(f(speed * f(1 + f(s.gustStrength * gust))) * 0.75)
          const was = [f(direction[0] * product), f(direction[1] * product)]
          hashes = 0
          const ran = counted.windAt(p, s)
          assert.equal(hashes, 0, 'no swirl read')
          for (let k = 0; k < 2; k++)
            assert.ok(Object.is(ran[k], was[k]), `${speed} ${direction} ${p}: ${ran} ${was}`)
        }
})
