// The GPU's newborns (`spawnWgsl.ts`), run from the shipped step program (`stepRun.fixture.ts`): each
// shape's birthplaces, the cone and the outward speed, the look's ranges, the seed, and the emitter's
// place, turn and space.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { stepRun, type RunParticle } from './stepRun.fixture.ts'
import { maxOf, minOf } from '../../../../../math/src/sequence/lists.ts'

const COUNT = 400

/** `count` newborns of `spec`, taken at a step of no time: each where it was born. */
function newborns(spec: Partial<ParticleEmitterSpec>, count = COUNT) {
  const emitter = new ParticleEmitter({
    capacity: count,
    speed: 0,
    acceleration: [0, 0, 0],
    ...spec,
  })
  const run = stepRun(emitter.pool)
  emitter.burst(count)
  run.step()
  return run.particles
}

const place = (p: RunParticle) => p.position.slice(0, 3)
const near = (a: number, b: number, tolerance = 1e-4) => Math.abs(a - b) <= tolerance

test('a box’s newborns fill it; on its surface, each lies on a face, every face taken by its area', () => {
  const inside = newborns({ shape: { kind: 'box', size: [2, 4, 6], offset: [10, 0, 0] } })
  for (const [x, y, z] of inside.map(place))
    assert.ok(Math.abs(x - 10) <= 1 && Math.abs(y) <= 2 && Math.abs(z) <= 3, `${x} ${y} ${z}`)
  const faces = new Map<string, number>()
  for (const [x, y, z] of newborns({ shape: { kind: 'box', size: [2, 4, 6], surface: true } }).map(
    place,
  )) {
    const on = [near(Math.abs(x), 1), near(Math.abs(y), 2), near(Math.abs(z), 3)]
    assert.ok(on.some(Boolean), `${x} ${y} ${z} is on no face`)
    const face = `${'xyz'[on.indexOf(true)]}${Math.sign([x, y, z][on.indexOf(true)])}`
    faces.set(face, (faces.get(face) ?? 0) + 1)
  }
  // Areas 24, 12 and 8 a face of x, y and z: shares 24/88, 12/88, 8/88 each side.
  for (const [face, area] of [
    ['x', 24],
    ['y', 12],
    ['z', 8],
  ] as const)
    for (const side of [1, -1]) {
      const share = (faces.get(`${face}${side}`) ?? 0) / COUNT
      assert.ok(near(share, area / 88, 0.06), `face ${face}${side}: ${share}`)
    }
})

test('a sphere’s newborns fill it, by volume; on its surface, at its radius', () => {
  const radii = newborns({ shape: { kind: 'sphere', radius: 2 } }).map((p) =>
    Math.hypot(...place(p)),
  )
  assert.ok(radii.every((r) => r <= 2 + 1e-5))
  // Uniform by volume: half of them within 2 · 0.5^(1/3).
  const within = radii.filter((r) => r <= 2 * 0.5 ** (1 / 3)).length / COUNT
  assert.ok(near(within, 0.5, 0.08), `${within}`)
  for (const p of newborns({ shape: { kind: 'sphere', radius: 2, surface: true } }))
    assert.ok(near(Math.hypot(...place(p)), 2, 1e-4))
})

test('a cylinder’s newborns stand about the up axis within its height, by volume; on its side, at its radius', () => {
  for (const surface of [false, true]) {
    const born = newborns({ shape: { kind: 'cylinder', radius: 1.5, height: 4, surface } }).map(
      place,
    )
    for (const [x, y, z] of born) {
      const r = Math.hypot(x, z)
      assert.ok(
        Math.abs(y) <= 2 + 1e-6 && (surface ? near(r, 1.5) : r <= 1.5 + 1e-6),
        `${x} ${y} ${z}`,
      )
    }
    // By volume: half of them within 1.5 / √2 of the axis; a quarter below −1 m.
    const within = born.filter(([x, , z]) => Math.hypot(x, z) <= 1.5 * Math.SQRT1_2).length / COUNT
    if (!surface) assert.ok(near(within, 0.5, 0.08), `${within}`)
    assert.ok(near(born.filter(([, y]) => y < -1).length / COUNT, 0.25, 0.07))
  }
})

test('a disc’s newborns lie flat across the up axis, a ring’s between its radii, by area', () => {
  const ring = newborns({ shape: { kind: 'disc', radius: 2, innerRadius: 1 } }).map(place)
  for (const [x, y, z] of ring)
    assert.ok(y === 0 && Math.hypot(x, z) >= 1 - 1e-6 && Math.hypot(x, z) <= 2 + 1e-6)
  // By area: within 1.5 m, (1.5² − 1) / (4 − 1) of them.
  const inner = ring.filter(([x, , z]) => Math.hypot(x, z) <= 1.5).length / COUNT
  assert.ok(near(inner, 1.25 / 3, 0.07), `${inner}`)
  for (const [x, , z] of newborns({ shape: { kind: 'disc', radius: 2, innerRadius: 2 } }).map(
    place,
  ))
    assert.ok(near(Math.hypot(x, z), 2), 'a circle')
})

test('a mesh’s newborns lie on its triangles, each by its area', () => {
  // Three right triangles of the plane z = 0, of areas 1, 2 and 5, at x = 0, 10 and 20.
  const legs = [
    [1, 2],
    [2, 2],
    [2, 5],
  ]
  const positions = legs.flatMap(([a, b], t) => [10 * t, 0, 0, 10 * t + a, 0, 0, 10 * t, b, 0])
  const born = newborns({ shape: { kind: 'mesh', positions } }).map(place)
  legs.forEach(([a, b], t) => {
    const on = born.filter(([x]) => x >= 10 * t - 1e-6 && x <= 10 * t + a + 1e-6)
    for (const [x, y, z] of on)
      assert.ok(z === 0 && (x - 10 * t) / a + y / b <= 1 + 1e-5, `${x} ${y}`)
    assert.ok(near(on.length / COUNT, (a * b) / 2 / 8, 0.05), `triangle ${t}: ${on.length / COUNT}`)
  })
  // The same triangle through indices.
  const indexed = newborns(
    { shape: { kind: 'mesh', positions: positions.slice(0, 9), indices: [2, 1, 0] } },
    50,
  )
  for (const [x, y] of indexed.map(place))
    assert.ok(x >= -1e-6 && y >= -1e-6 && x + y / 2 <= 1 + 1e-6)
})

test('newborns leave inside the cone at a speed of its range, plus the outward speed along the shape', () => {
  const cone = newborns({ direction: [0, 0, 2], spread: 0.3, speed: [2, 3] })
  for (const {
    velocity: [x, y, z],
  } of cone) {
    const speed = Math.hypot(x, y, z)
    assert.ok(speed >= 2 - 1e-5 && speed <= 3 + 1e-5, `speed ${speed}`)
    assert.ok(z / speed >= Math.cos(0.3) - 1e-5, 'inside the cone')
  }
  const out = newborns({ shape: { kind: 'sphere', radius: 2, surface: true }, normalSpeed: 4 })
  for (const p of out) {
    const [x, y, z] = place(p)
    for (let c = 0; c < 3; c++)
      assert.ok(near(p.velocity[c], 2 * [x, y, z][c], 1e-4), 'along the normal')
  }
})

test('a newborn’s life, size, aspect, turn, spin and colour are drawn from their ranges', () => {
  const look = newborns({
    lifetime: [1, 2],
    size: [0.1, 0.3],
    aspect: 2,
    rotation: [0, 1],
    spin: [-3, -1],
    color: [
      [1, 0, 0, 1],
      [0, 0, 1, 0.5],
    ],
  })
  for (const { velocity, shape, color } of look) {
    assert.ok(velocity[3] >= 1 && velocity[3] <= 2)
    assert.ok(shape[0] >= 0.1 - 1e-6 && shape[0] <= 0.3 + 1e-6 && near(shape[1], 2 * shape[0]))
    assert.ok(shape[2] >= 0 && shape[2] <= 1 && shape[3] >= -3 && shape[3] <= -1)
    // Between the two colours: red falls as blue rises, the opacity with them.
    assert.ok(near(color[0] + color[2], 1) && near(color[3], 1 - 0.5 * color[2]) && color[1] === 0)
  }
  const spread = (values: number[]) => maxOf(values) - minOf(values)
  // Each draw spread over most of its range: the half width's 0.2, the turn's 1, the spin's 2.
  for (const [word, width] of [
    [0, 0.2],
    [2, 1],
    [3, 2],
  ] as const)
    assert.ok(
      spread(look.map((p) => p.shape[word])) > 0.6 * width,
      `word ${word} spreads over its range`,
    )
  assert.ok(spread(look.map((p) => p.color[2])) > 0.6, 'colours spread between the two')
  assert.ok(spread(look.map((p) => p.velocity[3])) > 0.6, 'lives spread over the range')
})

test('one seed gives the same newborns, another seed others', () => {
  const of = (seed: number) => newborns({ seed, shape: { kind: 'sphere' } }, 8).map(place)
  assert.deepEqual(of(3), of(3))
  assert.notDeepEqual(of(3), of(4))
})
