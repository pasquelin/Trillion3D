// Every module a page writes is checked where it writes it (`./particleChecks.ts`): a value the GPU
// could not draw from is refused by name at `add` and at `update`, never on the image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ParticleEmitter, type ParticleSpawn } from './emitter.ts'

/** Whether `spawn` is refused with `code`, at creation and at an update. */
function refused(spawn: ParticleSpawn, code: string) {
  const pattern = new RegExp(`^Error: ${code}:`)
  assert.throws(
    () => new ParticleEmitter({ capacity: 4, ...spawn }),
    pattern,
    JSON.stringify(spawn),
  )
  const emitter = new ParticleEmitter({ capacity: 4 })
  assert.throws(() => emitter.update(spawn), pattern, JSON.stringify(spawn))
  assert.equal(emitter.pool.revision, 0, 'a refused update changes nothing')
}

test('the spawn’s own fields are refused by name', () => {
  refused({ rate: -1 }, 'PARTICLE_RATE')
  refused({ lifetime: 0 }, 'PARTICLE_SPAWN')
  refused({ speed: [0, Number.NaN] }, 'PARTICLE_SPAWN')
  refused({ direction: [0, 0, 0] }, 'PARTICLE_DIRECTION')
  refused({ spread: 4 }, 'PARTICLE_SPREAD')
  refused({ blend: 'alpha' as 'additive' }, 'PARTICLE_BLEND')
  refused({ size: [0, 1] }, 'PARTICLE_SIZE')
  refused({ softness: 0 }, 'PARTICLE_SIZE')
  refused({ size: Infinity }, 'PARTICLE_SIZE')
  refused({ size: [0.1, Infinity] }, 'PARTICLE_SIZE')
  refused({ softness: Infinity }, 'PARTICLE_SIZE')
})

test('a place, a look and a colour are refused by name', () => {
  refused({ origin: [0, 0] as unknown as [number, number, number] }, 'PARTICLE_PLACE')
  refused({ acceleration: [0, Infinity, 0] }, 'PARTICLE_PLACE')
  refused({ orientation: [0, 0, 0, 0.5] }, 'PARTICLE_PLACE')
  refused({ color: [1, 1, 1] as unknown as [number, number, number, number] }, 'PARTICLE_COLOR')
  refused(
    {
      color: [
        [1, 1, 1, 1],
        [1, 1, 1],
      ] as never,
    },
    'PARTICLE_COLOR',
  )
  refused({ fade: [0, 0, 0, Number.NaN] }, 'PARTICLE_COLOR')
  refused({ aspect: 0 }, 'PARTICLE_LOOK')
  refused({ rotation: [0, Number.NaN] }, 'PARTICLE_LOOK')
  refused({ spin: Number.NaN }, 'PARTICLE_LOOK')
  refused({ normalSpeed: [1, 2, 3] as never }, 'PARTICLE_LOOK')
  refused({ inheritVelocity: Infinity }, 'PARTICLE_LOOK')
})

test('a number in an array, or a range of one or three, is refused by name: the words would read no number', () => {
  refused({ lifetime: [0.5] as never }, 'PARTICLE_SPAWN')
  refused({ speed: [1, 2, 3] as never }, 'PARTICLE_SPAWN')
  refused({ size: [0.5] as never, softness: 1 }, 'PARTICLE_SIZE')
  refused({ rotation: [1] as never }, 'PARTICLE_LOOK')
  refused({ sortPriority: [0.5] as never }, 'PARTICLE_LOOK')
  refused(
    { flipbook: { image: { width: 2, height: 2 }, startFrame: [1] as never } },
    'PARTICLE_FLIPBOOK',
  )
  refused({ curlNoise: { strength: [2] as never } }, 'PARTICLE_FORCE')
  // A range of two and a number stay ranges.
  new ParticleEmitter({ capacity: 4, lifetime: [0.5, 1], speed: 2, size: [0.1, 0.2], spin: 1 })
})

test('a shape is refused by name', () => {
  refused({ shape: { kind: 'cone' } as never }, 'PARTICLE_SHAPE')
  refused({ shape: { kind: 'sphere', radius: 0 } }, 'PARTICLE_SHAPE')
  refused({ shape: { kind: 'cylinder', height: -1 } }, 'PARTICLE_SHAPE')
  refused({ shape: { kind: 'box', size: [1, -1, 1] } }, 'PARTICLE_SHAPE')
  refused({ shape: { kind: 'disc', radius: 1, innerRadius: 2 } }, 'PARTICLE_SHAPE')
  refused({ shape: { kind: 'point', offset: [0, 0, Number.NaN] } }, 'PARTICLE_SHAPE')
  refused({ shape: { kind: 'mesh', positions: [0, 0, 0, 1, 0] } }, 'PARTICLE_SHAPE')
  refused({ shape: { kind: 'mesh', positions: [0, 0, 0, 1, 0, 0] } }, 'PARTICLE_SHAPE')
  refused(
    { shape: { kind: 'mesh', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 3] } },
    'PARTICLE_SHAPE',
  )
  // A flat box is a rectangle to be born on: a size of 0 is allowed.
  new ParticleEmitter({ capacity: 4, shape: { kind: 'box', size: [2, 0, 2] } })
})

test('a curve is refused by name', () => {
  refused({ sizeOverLife: [] }, 'PARTICLE_CURVE')
  refused(
    {
      sizeOverLife: [
        { at: 0.5, value: 1 },
        { at: 0.2, value: 1 },
      ],
    },
    'PARTICLE_CURVE',
  )
  refused({ spinOverLife: [{ at: 1.5, value: 1 }] }, 'PARTICLE_CURVE')
  refused({ speedOverLife: [{ at: 0, value: Number.NaN }] }, 'PARTICLE_CURVE')
  refused({ colorOverLife: [{ at: 0, color: [1, 1, 1] as never }] }, 'PARTICLE_CURVE')
})

test('a force and a kill volume are refused by name', () => {
  refused({ drag: -1 }, 'PARTICLE_FORCE')
  refused({ wind: { resistance: -1 } }, 'PARTICLE_FORCE')
  refused({ wind: { velocity: [1, 0] as never } }, 'PARTICLE_FORCE')
  refused({ curlNoise: { frequency: 0 } }, 'PARTICLE_FORCE')
  refused({ curlNoise: { seed: 1.5 } }, 'PARTICLE_FORCE')
  refused({ attractor: { radius: -1 } }, 'PARTICLE_FORCE')
  refused({ attractor: { strength: Number.NaN } }, 'PARTICLE_FORCE')
  refused({ vortex: { axis: [0, 0, 0] } }, 'PARTICLE_FORCE')
  refused({ vortex: { pull: Infinity } }, 'PARTICLE_FORCE')
  refused({ killVolume: { kind: 'cone' as 'box' } }, 'PARTICLE_FORCE')
  refused({ killVolume: { size: [1, 0, 1] } }, 'PARTICLE_FORCE')
  refused({ killVolume: { kind: 'sphere', radius: 0 } }, 'PARTICLE_FORCE')
})
