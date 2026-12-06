// The forces of the step (`forcesWgsl.ts`), run from the shipped program (`stepRun.fixture.ts`): one
// particle at a time, its path against the force's own law.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { stepRun } from './stepRun.fixture.ts'
import { F32_SCOPE } from '../../../materials/texture/shaderRunF32.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { each } from '../../../materials/texture/shaderRunBuiltins.fixture.ts'
import { stepWgsl } from './stepWgsl.ts'
import { stepModules } from './moduleSet.ts'

const DT = 1 / 64

/** One particle of `spec` born still at the origin then stepped `steps` times of `DT`, where the
 *  first step's birth takes no time, its arithmetic in 32 bits with `f32` as the GPU's (`stepRun`):
 *  its place and velocity after each step. */
function path(
  spec: Partial<ParticleEmitterSpec>,
  steps: number,
  f32: boolean | Partial<typeof F32_SCOPE> = false,
) {
  const emitter = new ParticleEmitter({
    capacity: 1,
    lifetime: 100,
    acceleration: [0, 0, 0],
    speed: 0,
    ...spec,
  })
  const run = stepRun(emitter.pool, undefined, undefined, f32)
  emitter.burst(1)
  run.step()
  const out: { x: number[]; v: number[]; alive: boolean }[] = []
  for (let n = 0; n < steps; n++) {
    emitter.pool.advance(DT)
    run.step()
    const [p] = run.particles
    out.push({
      x: p.position.slice(0, 3),
      v: p.velocity.slice(0, 3),
      alive: p.position[3] < p.velocity[3],
    })
  }
  return out
}

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance

test('without a force, a particle follows the parabola of its acceleration exactly', () => {
  const steps = path({ acceleration: [0, -9.8, 0], direction: [1, 0, 0], speed: 2 }, 64)
  steps.forEach(({ x: [x, y] }, n) => {
    const t = (n + 1) * DT
    assert.ok(near(x, 2 * t, 1e-6) && near(y, -4.9 * t * t, 1e-6), `step ${n}: ${x} ${y}`)
  })
})

test('a drag sheds the velocity as e^(−k·t), a wind pulls it to the air’s, each exactly integrated', () => {
  const dragged = path({ drag: 2, direction: [1, 0, 0], speed: 3 }, 64)
  dragged.forEach(({ x: [x], v: [v] }, n) => {
    const t = (n + 1) * DT
    assert.ok(near(v, 3 * Math.exp(-2 * t), 1e-6), `velocity ${v}`)
    assert.ok(near(x, (3 / 2) * (1 - Math.exp(-2 * t)), 1e-6), `place ${x}`)
  })
  // Air at 4 m/s along z, a resistance of 2: the velocity tends to it as e^(−2·t).
  const blown = path({ wind: { velocity: [0, 0, 4], resistance: 2 } }, 64)
  const { v } = blown[blown.length - 1]
  assert.ok(near(v[2], 4 * (1 - Math.exp(-2 * 64 * DT)), 1e-5) && v[0] === 0, `${v}`)
})

test('a small drag under gravity moves as exactly in 32 bits as the GPU steps it', () => {
  const g = 9.8
  for (const k of [0.03, 0.003, 0.001]) {
    const steps = path({ drag: k, acceleration: [0, -g, 0] }, 64, true)
    const t = 64 * DT,
      fall = 1 - Math.exp(-k * t)
    // At rest under g, a drag k: v = −(g/k)(1 − e^(−k·t)), y = −(g/k)·t + (g/k²)(1 − e^(−k·t)).
    const [v, y] = [-(g / k) * fall, -(g / k) * t + (g / (k * k)) * fall]
    const { x, v: speed } = steps[63]
    assert.ok(Math.abs(speed[1] / v - 1) < 0.01, `drag ${k}: velocity ${speed[1]} vs ${v}`)
    assert.ok(Math.abs(x[1] / y - 1) < 0.01, `drag ${k}: place ${x[1]} vs ${y}`)
  }
})

/** `y`, a 32-bit float of (0, 1), `units` units of its last place above. */
const above = (y: number, units: number) =>
  Math.fround(y + units * 2 ** (Math.floor(Math.log2(y)) - 23))

test('a drag below k·dt = 0.1 reads no exponential: one three units of its last place off moves the same', () => {
  // WGSL lets a GPU's `exp` be three units of its last place off near 0; the velocity once settled
  // 1/(k·dt) times as far from the pull over the drag. Past k·dt = 0.1 the move reads it: the same
  // exponential off moves the particle otherwise — the step does call it.
  const run = (drag: number) => {
    const spec: Partial<ParticleEmitterSpec> = {
      drag,
      acceleration: [0, -9.8, 0],
      direction: [1, 0, 0],
      speed: 3,
    }
    const off = { ...F32_SCOPE, exp: each((x) => above(Math.fround(Math.exp(Number(x))), 3)) }
    return [path(spec, 64, true), path(spec, 64, off)]
  }
  const [exact, off] = run(2)
  assert.deepEqual(off, exact, 'k·dt = 0.031')
  const [large, largeOff] = run(8)
  assert.notDeepEqual(largeOff, large, 'k·dt = 0.125')
})

test('a drag past what 32 bits tell of a step stops the particle in one, at the pull over the drag, the place it coasts exact', () => {
  // At k·dt = 2^25 a step's share `shed/dt` taken as 1 less a number near 1 is 0: no drag at all;
  // at k·dt = 7·2^20 it is a few units of 2^-24 off, and `v + (f·dt − v·k·dt)·shed/dt` keeps a unit
  // of the velocity's last place where `v·e^(−k·dt)` keeps none.
  const spec = { acceleration: [0, -9.8, 0], direction: [1, 0, 0], speed: 1.75 } as const
  for (const drag of [2 ** 31, 7 * 2 ** 26]) {
    const steps = path({ ...spec, drag }, 2, true)
    assert.ok(near(steps[0].x[0] * drag, 1.75, 1e-6), `drag ${drag}: coasted ${steps[0].x[0]}`)
    for (const { v } of steps)
      assert.ok(v[0] === 0 && near(v[1] * drag, -9.8, 1e-5), `drag ${drag}: velocity ${v}`)
  }
})

/** The velocity after each of `steps` steps, in 32 bits, of a particle born at 3 m/s along x under
 *  gravity along y, its drag k·dt = `kt`: the first reads `v_x = 3 − 3·kt·early` and `v_y =
 *  g·dt·early`, `early` the share of the step's pull the move gives. */
const thrown = (kt: number, steps = 1) =>
  path(
    { acceleration: [0, -9.8, 0], direction: [1, 0, 0], speed: 3, drag: kt / DT },
    steps,
    true,
  ).map(({ v }) => v)

/** The gravity as 32 bits hold it, and the most a rounding to 32 bits moves a number, as a share
 *  of it. */
const G = Math.fround(-9.8),
  U = 2 ** -24

test('a drag of k·dt from 0.1 to 16 keeps e^(−k·dt) of the velocity and gives (1 − e^(−k·dt))/(k·dt) of the pull, to its 32-bit roundings', () => {
  // Each of the exponential, 1 less it, that over k·dt, its product by the pull or the velocity and
  // the velocity's sum rounds once, by U of itself at most; 1 less the exponential grows the
  // exponential's by e^(−k·dt)/(1 − e^(−k·dt)), 1.6 at most here: `early` within 5 U, v_x within
  // 5 U of 3 m/s. At k·dt = 12, `early` taken as 1 − k·dt·late is 15 U off.
  for (const kt of [0.5, 4, 12]) {
    const [v] = thrown(kt)
    const early = -Math.expm1(-kt) / kt,
      read = v[1] / (G * DT)
    assert.ok(Math.abs(read / early - 1) <= 5 * U, `k·dt ${kt}: early ${read} vs ${early}`)
    assert.ok(Math.abs(v[0] - 3 * Math.exp(-kt)) <= 5 * U * 3, `k·dt ${kt}: velocity ${v[0]}`)
  }
})

test('a drag past k·dt = 16 rests the velocity at the pull over the drag in one step, and keeps e^(−k·dt) of the one it had', () => {
  // The rest: 1/(k·dt) and its product by the pull each round once, within 2 U of it; what is left
  // of 3 m/s, below 10^-42, is nothing beside it. At k·dt = 100, `early` taken as 1 − k·dt·late
  // is 16 U off.
  for (const kt of [100, 1e4]) {
    const rest = G / (kt / DT)
    for (const [x, y, z] of thrown(kt, 2))
      assert.ok(
        Math.abs(y / rest - 1) <= 2 * U && Math.abs(x) < 1e-42 && z === 0,
        `k·dt ${kt}: ${[x, y, z]}`,
      )
  }
  // What it keeps of 3 m/s, 3·e^(−k·dt), within two roundings, the exponential's and its product's:
  // 3 U. `v + (f·dt − v·k·dt)·early` would leave a whole number of 2^-22, the last unit of 3,
  // where 3·e^(−k·dt) is far less than one such unit: 0 at these steps.
  for (const kt of [20, 64]) {
    const [v] = thrown(kt)
    assert.ok(Math.abs(v[0] / (3 * Math.exp(-kt)) - 1) <= 3 * U, `k·dt ${kt}: kept ${v[0]}`)
  }
})

test('the curl noise swirls without gathering: its field has no divergence, and the seed makes another', () => {
  const emitter = new ParticleEmitter({ capacity: 1, curlNoise: { strength: 1 } })
  const { curlNoise } = shaderRun<{ curlNoise: (x: number[], seed: number) => number[] }>(
    stepWgsl(false, stepModules(emitter.pool.spawn)),
    ['curlNoise'],
    { step: {}, params: {}, state: {}, partials: [], curves: [], mesh: [] },
  )
  const h = 1e-4
  let largest = 0
  for (const at of [
    [0.3, 1.7, 2.2],
    [5.1, -3.4, 0.6],
    [-7.7, 2.05, 9.9],
  ]) {
    let divergence = 0
    for (let c = 0; c < 3; c++) {
      const [plus, minus] = [h, -h].map(
        (d) =>
          curlNoise(
            at.map((x, k) => x + (k === c ? d : 0)),
            0,
          )[c],
      )
      divergence += (plus - minus) / (2 * h)
    }
    largest = Math.max(largest, Math.hypot(...curlNoise(at, 0)))
    assert.ok(Math.abs(divergence) < 1e-4, `divergence ${divergence} at ${at}`)
    assert.notDeepEqual(curlNoise(at, 0), curlNoise(at, 1), 'another seed, another field')
  }
  assert.ok(largest > 0.1, `a field that moves: ${largest}`)
})

test('the curl noise accelerates a particle by its strength, and drifts with its pan', () => {
  // One step from rest at a point of the field: the field there, times the strength, times the step.
  const at = { kind: 'point', offset: [0.3, 0.6, 0.2] } as const
  const [strong] = path({ shape: at, curlNoise: { strength: 2 } }, 1)
  const [weak] = path({ shape: at, curlNoise: { strength: 1 } }, 1)
  assert.ok(Math.hypot(...weak.v) > 0, 'moved')
  for (let c = 0; c < 3; c++) assert.ok(near(strong.v[c], 2 * weak.v[c], 1e-9))
  // A field drifting by 3 m/s has moved by its second step's clock: another place of it.
  const [, still] = path({ shape: at, curlNoise: { strength: 2 } }, 2)
  const [, drifting] = path({ shape: at, curlNoise: { strength: 2, pan: [3, 0, 0] } }, 2)
  assert.notDeepEqual(drifting.v, still.v)
})

test('an attractor pulls toward its point within its radius, with its falloff, and kills within its kill radius', () => {
  const pulled = path({ attractor: { position: [0, 0, 10], strength: 5 } }, 8)
  for (const [n, { v }] of pulled.entries())
    assert.ok(near(v[2], 5 * (n + 1) * DT, 1e-6) && v[0] === 0)
  assert.equal(
    path({ attractor: { position: [0, 0, 10], radius: 9 } }, 4)[3].v[2],
    0,
    'beyond the radius',
  )
  // At 10 m of a radius of 20 and a falloff of 2: a quarter of the pull.
  const fallen = path(
    { attractor: { position: [0, 0, 10], strength: 4, radius: 20, falloff: 2 } },
    1,
  )
  assert.ok(near(fallen[0].v[2], 4 * 0.25 * DT, 1e-4), `${fallen[0].v[2]}`)
  const killed = path({ attractor: { position: [0, 0, 1], strength: 0, killRadius: 2 } }, 1)
  assert.equal(killed[0].alive, false)
})

test('a vortex turns a particle about its axis at its speed, its distance to the axis kept; its pull draws it in', () => {
  const turned = path(
    { shape: { kind: 'point', offset: [2, 0, 0] }, vortex: { axis: [0, 1, 0], speed: 1 } },
    64,
  )
  turned.forEach(({ x: [x, y, z] }, n) => {
    const angle = (n + 1) * DT
    // Counterclockwise looking down the up axis: from +x toward −z.
    assert.ok(
      near(x, 2 * Math.cos(angle), 1e-5) && near(z, -2 * Math.sin(angle), 1e-5) && y === 0,
      `${x} ${z}`,
    )
  })
  // Its velocity turns with it: +z toward +x, as its place goes from +x toward −z.
  const carried = path(
    {
      shape: { kind: 'point', offset: [2, 0, 0] },
      direction: [0, 0, 1],
      speed: 1,
      vortex: { axis: [0, 1, 0], speed: 1 },
    },
    16,
  )
  carried.forEach(({ v: [x, , z] }, n) => {
    const angle = (n + 1) * DT
    assert.ok(near(x, Math.sin(angle), 1e-5) && near(z, Math.cos(angle), 1e-5), `${x} ${z}`)
  })
  const pulled = path(
    { shape: { kind: 'point', offset: [2, 0, 0] }, vortex: { speed: 0, pull: 3 } },
    1,
  )
  assert.ok(near(pulled[0].v[0], -3 * DT, 1e-6))
})

test('a kill volume kills inside it, or outside it inverted, as a box or a sphere', () => {
  const at = (offset: [number, number, number], killVolume: ParticleEmitterSpec['killVolume']) =>
    path({ shape: { kind: 'point', offset }, killVolume }, 1)[0].alive
  assert.equal(at([0.4, 0, 0], { size: [1, 1, 1] }), false)
  assert.equal(at([0.6, 0, 0], { size: [1, 1, 1] }), true)
  assert.equal(at([0.6, 0, 0], { size: [1, 1, 1], invert: true }), false)
  assert.equal(at([0, 0.9, 0], { kind: 'sphere', radius: 1 }), false)
  assert.equal(at([0.8, 0.8, 0], { kind: 'sphere', radius: 1 }), true)
  assert.equal(at([5.2, 0, 0], { center: [5, 0, 0], size: [1, 1, 1] }), false, 'about its centre')
})

test('the speed over life scales a particle’s motion by its share of life', () => {
  // Lives 1 s, moves 1 m/s; its motion halved past half its life.
  const curve = [
    { at: 0.5, value: 1 },
    { at: 0.5001, value: 0.5 },
  ]
  const steps = path({ lifetime: 1, direction: [1, 0, 0], speed: 1, speedOverLife: curve }, 64)
  const half = steps[31].x[0],
    end = steps[63].x[0]
  assert.ok(near(half, 0.5, 0.02) && near(end - half, 0.25, 0.02), `${half} ${end}`)
})
