// The emitter's schema (`PARTICLE_EMITTER_SCHEMA`) refuses what the emitter refuses: each spec the
// checks refuse by a bound (`../modules/particles/particleBounds.ts`) fails the schema too, and the spec at
// every bound's edge it keeps passes both.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Ajv } from 'ajv'
import { PARTICLE_EMITTER_SCHEMA } from './particleEmitterSchema.ts'
import { ParticleEmitter } from '../modules/particles/kit.fixture.ts'
import type { ParticleEmitterSpec } from '../modules/particles/index.ts'

const valid = new Ajv({ strict: false }).compile(PARTICLE_EMITTER_SCHEMA)

/** Specs the emitter refuses for a number out of its bounds, each but for that number valid. */
const REFUSED: Partial<ParticleEmitterSpec>[] = [
  { rate: -1 },
  { timeScale: -0.5 },
  { warmup: -1 },
  { lifetime: 0 },
  { lifetime: [0, 1] },
  { lifetime: [-1, 2] },
  { size: 0 },
  { size: [0, 0.2] },
  { softness: 0 },
  { aspect: 0 },
  { stretch: -1 },
  { spread: 4 },
  { drag: -0.1 },
  { shape: { kind: 'sphere', radius: 0 } },
  { shape: { kind: 'cylinder', height: 0 } },
  { shape: { kind: 'box', size: [1, -1, 1] } },
  { shape: { kind: 'disc', innerRadius: -1 } },
  { wind: { resistance: -1 } },
  { curlNoise: { frequency: 0 } },
  { attractor: { radius: -1 } },
  { killVolume: { kind: 'sphere', radius: 0 } },
  { killVolume: { size: [1, 0, 1] } },
  { cull: { distance: 0 } },
  { cull: { outsideView: -1 } },
  { collision: { friction: 1.5 } },
  { collision: { depthBounds: 0 } },
  { sizeOverLife: [{ at: 1.5, value: 1 }] },
  { sizeOverLife: [{ at: -0.5, value: 1 }] },
]

test('every spec the emitter refuses for a bound fails the schema', () => {
  for (const spec of REFUSED) {
    const full = { capacity: 8, ...spec } as ParticleEmitterSpec
    assert.throws(
      () => new ParticleEmitter(full),
      /^Error: PARTICLE_/,
      `the emitter refuses ${JSON.stringify(spec)}`,
    )
    assert.equal(valid(full), false, `the schema refuses ${JSON.stringify(spec)}`)
  }
})

test('the specs at the bounds’ edges pass both', () => {
  const edge: ParticleEmitterSpec = {
    capacity: 8,
    rate: 0,
    timeScale: 0,
    lifetime: [0.001, 2],
    size: 0.001,
    aspect: 0.001,
    stretch: 0,
    spread: Math.PI,
    shape: { kind: 'box', size: [0, 1, 0] },
    killVolume: { size: [0.001, 1, 1] },
    collision: { friction: 1, restitution: 0 },
    sizeOverLife: [
      { at: 0, value: 1 },
      { at: 1, value: 2 },
    ],
  }
  assert.doesNotThrow(() => new ParticleEmitter(edge))
  assert.equal(valid(edge), true, JSON.stringify(valid.errors))
})
