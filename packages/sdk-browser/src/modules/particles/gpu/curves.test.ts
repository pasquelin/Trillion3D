// The curves over a particle's life (`curveTable.ts`): baked once a change, read by the draw's
// vertex stage (`particlesWgsl.ts`) for the colour, the size and the turn, run from the shipped
// program; a look without a curve reads no table.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bakeCurves, CURVE_FLOATS } from './curveTable.ts'
import { particleDrawShader } from './particlesWgsl.ts'
import { PLAIN_LOOK } from '../../../gpu/core/engineShaders.particles.fixture.ts'
import { drawModules } from './moduleSet.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { drawScope } from './drawScope.fixture.ts'
import {
  ParticleEmitter,
  type ParticleSpawn,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'

const near = (a: number, b: number, tolerance = 1e-5) => Math.abs(a - b) <= tolerance
const baked = (spawn: ParticleSpawn) =>
  bakeCurves(new Float32Array(new ArrayBuffer(CURVE_FLOATS * 4)), spawn)
/** Sample `n`'s eight words. */
const sample = (table: Float32Array, n: number) => [...table.subarray(n * 8, n * 8 + 8)]
/** The table's last sample: eight words a sample. */
const LAST = CURVE_FLOATS / 8 - 1

test('a curve is linear between its keys and held past its ends; none is 1', () => {
  const table = baked({
    sizeOverLife: [
      { at: 0.25, value: 2 },
      { at: 0.75, value: 4 },
    ],
    colorOverLife: [
      { at: 0, color: [1, 1, 1, 1] },
      { at: 1, color: [0, 0.5, 1, 0] },
    ],
  })
  const at = (share: number) => sample(table, Math.round(share * LAST))
  assert.equal(at(0)[4], 2, 'held before the first key')
  assert.ok(near(at(0.5)[4], 3, 0.02), `${at(0.5)[4]}`)
  assert.equal(at(1)[4], 4, 'held after the last')
  assert.deepEqual(at(1).slice(0, 4), [0, 0.5, 1, 0])
  assert.equal(at(0.5)[6], 1, 'no speed curve: a factor of 1')
})

test('the spin’s table is the integral of its curve from birth', () => {
  // A spin falling from 1 to 0 over the life: its integral, t − t²/2, is 1/2 at death.
  const table = baked({
    spinOverLife: [
      { at: 0, value: 1 },
      { at: 1, value: 0 },
    ],
  })
  for (const share of [0.25, 0.5, 1]) {
    const n = Math.round(share * LAST),
      t = n / LAST
    assert.ok(near(sample(table, n)[5], t - (t * t) / 2, 1e-6), `at ${t}`)
  }
})

/** The draw's vertex stage of a look, run on one particle of `spawn` born at its share of life
 *  `life`: its corner's place and its colour. */
function drawn(spawn: ParticleSpawn, life: number, corner = 3) {
  const { pool } = new ParticleEmitter({ capacity: 1, ...spawn })
  const look = drawModules(pool.spawn),
    table = baked(pool.spawn)
  const particle = {
    position: [0, 0, 0, life * 2],
    velocity: [0, 0, 0, 2],
    shape: [0.5, 0.5, 0, 1],
    color: [1, 1, 1, 1],
  }
  const scope = drawScope(
    {
      clip: new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
      right: [1, 0, 0],
      up: [0, 1, 0],
      ending: [0, 0, 0, 0],
    },
    [particle],
    {
      tables: Array.from({ length: CURVE_FLOATS / 4 }, (_, i) => [
        ...table.subarray(i * 4, i * 4 + 4),
      ]),
    },
  )
  const { vs } = shaderRun<{ vs: (v: number, i: number) => { local: number[]; color: number[] } }>(
    particleDrawShader(look),
    ['vs'],
    scope,
  )
  return vs(corner, 0)
}

test('the draw grows a particle by its size curve and colours it by its colour curve, at its share of life', () => {
  const plain = drawn({}, 0.5)
  assert.deepEqual(plain.local.slice(0, 2), [0.5, 0.5], 'its own half size, no curve')
  assert.deepEqual(plain.color, [0.5, 0.5, 0.5, 0.5], 'faded half way to its ending')
  const grown = drawn(
    {
      sizeOverLife: [
        { at: 0, value: 1 },
        { at: 1, value: 3 },
      ],
    },
    0.5,
  )
  assert.ok(near(grown.local[0], 1, 0.01), `twice its size half way: ${grown.local}`)
  const coloured = drawn(
    {
      colorOverLife: [
        { at: 0, color: [1, 0, 0, 1] },
        { at: 1, color: [0, 0, 1, 0] },
      ],
    },
    0.25,
  )
  assert.ok(
    near(coloured.color[0], 0.75, 0.01) &&
      near(coloured.color[2], 0.25, 0.01) &&
      near(coloured.color[3], 0.75, 0.01),
  )
})

test('the draw turns a particle by its spin, at its rate or by its curve', () => {
  // A spin of 1 rad/s, lived 1 s: turned by 1 rad, the corner (1, 1) with it.
  const [x, y] = drawn({ spin: 1 }, 0.5).local
  const angle = 1
  assert.ok(
    near(x, 0.5 * (Math.cos(angle) + Math.sin(angle)), 1e-5) &&
      near(y, 0.5 * (Math.cos(angle) - Math.sin(angle)), 1e-5),
  )
  // Halved by its curve over its whole life of 2 s: a turn of 1 rad at its end, not 2.
  const curved = drawn({ spin: 1, spinOverLife: [{ at: 0, value: 0.5 }] }, 0.999).local
  assert.ok(near(curved[0], 0.5 * (Math.cos(1) + Math.sin(1)), 2e-3), `${curved}`)
})

test('a look without a curve reads no table, one with a curve binds its arena’s, from its rows', () => {
  assert.ok(!particleDrawShader(PLAIN_LOOK).includes('tables'))
  const look = drawModules(
    new ParticleEmitter({ capacity: 1, sizeOverLife: [{ at: 0, value: 1 }] }).pool.spawn,
  )
  const text = particleDrawShader(look)
  assert.ok(text.includes('var<storage, read> tables') && text.includes('curveBase = draw.curves'))
})
