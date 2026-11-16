// A sprite along its velocity (`ParticleBirth.align`, `stretch`), run from the shipped draw program
// on the processor: across the view by default; along its velocity as the view sees it, its length
// lengthened by the way it goes across the view in `stretch` seconds, as Niagara's velocity-aligned
// sprite; the view's up where it heads straight along the view; its words written by the pool.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ParticleEmitter } from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import type { ParticleSpawn } from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { drawModules } from './moduleSet.ts'
import { particleDrawShader } from './particlesWgsl.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { DRAW, DRAW_FLOATS, writeDrawWords } from '../drawWords.ts'
import { drawScope } from './drawScope.fixture.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** The corner (+1, +1) of a particle of `spawn` moving at `velocity`, half size 0.5, under a view
 *  whose right is x and up is y: its place in the pool's frame. */
function corner(spawn: ParticleSpawn, velocity: number[]) {
  const { pool } = new ParticleEmitter({ capacity: 1, ...spawn })
  const particle = {
    position: [0, 0, 0, 1],
    velocity: [...velocity, 2],
    shape: [0.5, 0.5, 0, 0],
    color: [1, 1, 1, 1],
  }
  const scope = drawScope(
    {
      clip: new Mat(IDENTITY),
      right: [1, 0, 0],
      up: [0, 1, 0],
      ending: [0, 0, 0, 0],
      stretch: spawn.stretch ?? 0,
    },
    [particle],
  )
  const { vs } = shaderRun<{ vs: (v: number, i: number) => { local: number[] } }>(
    particleDrawShader(drawModules(pool.spawn)),
    ['vs'],
    scope,
  )
  return vs(3, 0).local.map((x) => Math.round(x * 1e6) / 1e6 + 0)
}

test('a sprite faces the view, upright on the screen, whatever its velocity', () => {
  assert.deepEqual(corner({}, [3, 0, 0]), [0.5, 0.5, 0])
})

test('along its velocity, a sprite’s height lies along the way it goes across the view', () => {
  const aligned = { align: 'velocity' } as const
  assert.deepEqual(corner(aligned, [3, 0, 0]), [0.5, -0.5, 0], 'heading right: its up is right')
  assert.deepEqual(corner(aligned, [0, -4, 0]), [-0.5, -0.5, 0], 'falling: its up is down')
  assert.deepEqual(corner(aligned, [0, 0, 5]), [0.5, 0.5, 0], 'along the view: upright')
})

test('stretched, its length takes the way it goes across the view in `stretch` seconds', () => {
  // 3 m/s across the view for 0.2 s: 0.6 m more length, 0.3 more half length.
  assert.deepEqual(corner({ align: 'velocity', stretch: 0.2 }, [3, 0, 4]), [0.8, -0.5, 0])
  const out = new Float32Array(DRAW_FLOATS)
  const { pool } = new ParticleEmitter({ capacity: 1, align: 'velocity', stretch: 0.2 })
  writeDrawWords(out, pool, IDENTITY, [0, 0, 0, 0])
  assert.equal(out[DRAW.at.stretch], Math.fround(0.2), 'the pool writes its stretch')
})

test('an alignment it does not name, or a stretch below 0, is refused', () => {
  for (const look of [{ align: 'screen' as 'camera' }, { stretch: -1 }, { stretch: Number.NaN }])
    assert.throws(() => new ParticleEmitter({ capacity: 1, ...look }), /^Error: PARTICLE_LOOK/)
})
