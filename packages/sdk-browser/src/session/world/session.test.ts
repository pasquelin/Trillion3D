import test from 'node:test'
import assert from 'node:assert/strict'
import { attachParticles, awaitViewPages, registerWorld } from './session.ts'
import type { JobProgress } from '../../../../sdk-core/src/runtime/jobs/jobs.ts'
import type { MeasuredWorld } from '../explorer.ts'
import type { BeforeFrameInfo } from './frames/frames.ts'
import type { World } from './world.ts'
import { ParticleEmitter } from '../../../../sdk-core/src/modules/particles/kit.fixture.ts'
import type { ParticlePool } from '../../../../sdk-core/src/modules/particles/engine.ts'
import { WorldClock } from './frames/worldClock.ts'
import { createParticleSet } from '../../modules/particles/engine.ts'
import type { WorldParts } from './worldParts.ts'
import type { ImageWait } from './readiness.ts'

test('world.awaitPages says the view opens, waits for it, then for pages alone, never an image', async () => {
  const steps: unknown[] = []
  const session = {
    awaitPages: async (options?: { image?: boolean }) => void steps.push(options),
  } as unknown as MeasuredWorld
  const runtime = {
    drawable: async () => void steps.push('drawable'),
    handing: () => false,
    // The session stays: the wait settles as the pages do.
    untilEnded: (_: unknown, waited: Promise<unknown>) => waited.then(() => {}),
    models: [],
  }
  const onProgress = (event: JobProgress) => void steps.push(event.phase)
  await awaitViewPages(runtime, () => session, onProgress)
  assert.deepEqual(steps, ['session', 'drawable', { image: false, onProgress }])
})

// A mesh moving to a new row is handed over by a pass of the world's readiness once that row's
// pages landed (`handingOf`): the wait passes again, its images landing them, until none waits —
// one wait kept across its passes and its hand-overs, which holds the meshes it first saw waiting
// and when (`ImageWait`). The readiness keeps nothing per wait: it is handed none (#1606).
// Mutant: `awaitViewPages` makes a new wait at each pass — three waits, where one.
test('world.awaitPages passes again while a mesh waits on its hand-over, then ends', async () => {
  const steps: unknown[] = []
  const session = {
    awaitPages: async () => void steps.push('pages'),
  } as unknown as MeasuredWorld
  const waits = new Set<ImageWait>()
  let handing = 2
  const runtime = {
    drawable: async () => void steps.push('drawable'),
    handing: (wait: ImageWait) => (waits.add(wait), handing-- > 0),
    untilEnded: (_: unknown, waited: Promise<unknown>) => waited.then(() => {}),
    models: [],
  }
  await awaitViewPages(runtime, () => session)
  assert.deepEqual(steps, ['drawable', 'pages', 'drawable', 'pages', 'drawable', 'pages'])
  assert.equal(waits.size, 1, 'one wait across its passes and its hand-overs')
})

// The measurement's pools ask their frames through the world's own `invalidate`, which notes
// `CAUSE.invalidate` (`worldMethods.ts`); the page's emitters through the set's, as they always did.
test('attachParticles declares the pool in the world’s particles, for its sessions and frames', () => {
  type Hook = (frame: BeforeFrameInfo) => void
  const hooks = new Set<Hook>()
  let asked = 0,
    own = 0
  const add = (hook: Hook) => (hooks.add(hook), () => hooks.delete(hook))
  const held = { particles: [] as ParticlePool[] }
  const particles = createParticleSet(held.particles, {
    quality: { get: () => 'smooth' },
    clock: new WorldClock(() => 0),
    beforeFrame: add,
    onFrame: add,
    invalidate: () => void own++,
    release() {},
  })
  particles.life.start()
  const world = { invalidate: () => void asked++ } as unknown as World
  const parts = { particles } as unknown as WorldParts
  registerWorld(world, {
    session: () => null,
    last: () => null,
    awaitPages: async () => {},
    parts,
  })
  const pool = new ParticleEmitter({ capacity: 8, qualityShare: { smooth: 0.5 } }).pool
  const remove = attachParticles(world, pool)
  assert.deepEqual([held.particles, asked], [[pool], 1], 'held, and a frame asked')
  for (const again of [world, {} as World])
    assert.throws(() => attachParticles(again, pool), /^Error: PARTICLES_ATTACH/)
  const frame = () => hooks.forEach((hook) => hook({ delta: 0.02, realDelta: 0.02, time: 0.02 }))
  frame()
  assert.equal(asked, 1, 'an idle pool asks for no frame')
  pool.birth(1)
  frame()
  assert.equal(asked, 2, 'a moving one asks for the next')
  assert.equal(pool.pending, 0.02, "the world's frame time is the step's, the idle one not")
  assert.equal(pool.effects, 'smooth', "the world's effects quality, its share read by it")
  remove()
  assert.deepEqual([held.particles, hooks.size, asked], [[], 0, 3], 'and an image to release it')
  assert.equal(own, 0, "every frame asked through the world's invalidate")
  particles.handle.add({ capacity: 8 }).dispose()
  assert.deepEqual([asked, own], [3, 2], "a page's emitter asks through the set's own")
})
