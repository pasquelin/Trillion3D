// The particles are a module, on by default: a world that says nothing of it attaches each emitter
// as it always did; switched off, an emitter added is checked and held declared — no pool attached,
// no code asked, no frame, no translucency target —; its stop detaches every pool and gives back
// what the GPU holds of them, its start attaches them again in the order they came, each from its
// beginning. While it runs, the last pool let go keeps the GPU's for the next.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { ParticleEmitter } from '../../../../sdk-core/src/modules/particles/emitter.ts'
import type { ParticlePool } from '../../../../sdk-core/src/modules/particles/particles.ts'
import { PARTICLES_MODULE } from '../../../../sdk-core/src/modules/particles/descriptor.ts'
import { families } from '../../session/host/families.ts'
import { WorldClock } from '../../session/world/frames/worldClock.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { drawsTranslucency } from '../../frame/prepare/targetAllocation.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createParticleSet } from './emitterSet.ts'
import { releaseParticles } from './gpu/webgpuParticleFrame.ts'
import { declared } from '../../../../sdk-core/src/modules/descriptor.fixture.ts'

/** A world's particles under its modules: the held pools, the set, the modules, and what they
 *  asked — the particles' code (`families.particles.get`, never loaded), a frame, a release. */
function worldOf(t: TestContext) {
  const asked = t.mock.method(families.particles, 'get', () => undefined)
  const pools: ParticlePool[] = []
  const told = { frames: 0, released: 0 }
  const set = createParticleSet(pools, {
    quality: { get: () => 'max' },
    clock: new WorldClock(() => 0),
    beforeFrame: () => () => {},
    onFrame: () => () => {},
    invalidate: () => void told.frames++,
    release: () => void told.released++,
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { particles: set.life },
  })
  t.after(() => modules.dispose())
  return { pools, set, modules, told, code: () => asked.mock.callCount() }
}

/** Whether a frame of `pools` makes the translucency target, a scene of no other blend. */
const translucent = (pools: readonly ParticlePool[]) =>
  drawsTranslucency({
    blendState: { blendGpu: [], frontGranted: undefined },
    context: { particles: pools },
  } as unknown as WebgpuPagesRuntime)

test('the particles module is on by default and has no parts', () => {
  assert.deepEqual(declared(PARTICLES_MODULE), ['particles', true, [], []])
})

test('no word: an emitter is attached as it always was, its code asked, a frame asked', (t) => {
  const { pools, set, modules, told, code } = worldOf(t)
  assert.deepEqual(modules.page.state('particles'), { enabled: true, by: 'default', parts: {} })
  set.handle.add({ capacity: 8, rate: 10 })
  assert.deepEqual([pools.length, code(), told.frames], [1, 1, 1])
  assert.ok(translucent(pools), 'its frame opens the translucency target')
})

test('off: an emitter added is checked and declared, and asks nothing', (t) => {
  const { pools, set, modules, told, code } = worldOf(t)
  modules.page.set('particles', false)
  assert.throws(() => set.handle.add({ capacity: 8, rate: -1 }), /PARTICLE_RATE/, 'as when on')
  const fire = set.handle.add({ capacity: 8, rate: 10 })
  fire.update({ rate: 20 })
  fire.burst(4)
  fire.advance(1)
  fire.restart()
  assert.throws(() => fire.burst(-1), /PARTICLE_BURST/, 'its calls checked')
  assert.throws(() => fire.advance(-1), /PARTICLE_TIME/)
  assert.equal(fire.alive, 0, 'no live particle')
  assert.deepEqual([pools, code(), told.frames], [[], 0, 0])
  assert.equal(translucent(pools), false, 'no translucency target')
})

test('stop detaches the pools and releases the GPU once; start attaches them in their order', (t) => {
  const { pools, set, modules, told } = worldOf(t)
  const [a, b, c] = [1, 2, 3].map(() => set.handle.add({ capacity: 8, rate: 10, warmup: 0.5 }))
  const declared = [...pools]
  b!.advance(2)
  declared[0]!.alive = 5 // a count read back before the stop
  modules.page.set('particles', false)
  assert.deepEqual([pools, told.released], [[], 1], 'nothing held, the GPU’s given back')
  assert.equal(a!.alive, 0, 'a handle still answers, declared')
  b!.update({ rate: 30 })
  modules.page.set('particles', true)
  assert.deepEqual(pools, declared, 'back in the order added')
  assert.equal(a!.alive, 0, 'no count of before')
  assert.deepEqual(
    pools.map(({ ahead, restarts, spawn }) => [ahead, restarts, spawn.rate]),
    [
      [0.5, 1, 10],
      [0.5, 1, 30],
      [0.5, 1, 10],
    ],
    'each from its beginning, its warm-up asked, as declared since',
  )
  c!.dispose()
  modules.page.set('particles', false)
  modules.page.set('particles', true)
  assert.deepEqual(pools, declared.slice(0, 2), 'a disposed emitter is no longer declared')
})

test('a handle counts the times its pool was emptied: its own restart, the module’s start', (t) => {
  const { set, modules } = worldOf(t)
  const fire = set.handle.add({ capacity: 8, rate: 10 })
  const before = fire.restarts
  fire.restart()
  assert.equal(fire.restarts, before + 1, 'its own')
  modules.page.set('particles', false)
  modules.page.set('particles', true)
  assert.equal(fire.restarts, before + 2, 'started again from its beginning')
})

test('off, on, then a new emitter: the order is still as they came', (t) => {
  const { pools, set, modules } = worldOf(t)
  set.handle.add({ capacity: 8 })
  modules.page.set('particles', false)
  set.handle.add({ capacity: 8 })
  modules.page.set('particles', true)
  set.handle.add({ capacity: 8 })
  const third = pools[2]!
  modules.page.set('particles', false)
  modules.page.set('particles', true)
  assert.equal(pools.length, 3)
  assert.equal(pools[2], third, 'the last added drawn last')
})

test('on, the last pool let go keeps the GPU; the stop gives it back, asking no frame itself', (t) => {
  const { set, modules, told } = worldOf(t)
  set.handle.add({ capacity: 8 }).dispose()
  assert.equal(told.released, 0, 'kept for the next effect')
  const frames = told.frames
  modules.page.set('particles', false)
  assert.deepEqual([told.released, told.frames], [1, frames], 'given back at the stop')
})

test('a measurement pool is declared as an emitter is: held while off, attached on', (t) => {
  const { pools, set, modules } = worldOf(t)
  modules.page.set('particles', false)
  const pool = new ParticleEmitter({ capacity: 8 }).pool
  const forget = set.declare(pool)
  assert.throws(() => set.declare(pool), /^Error: PARTICLES_ATTACH/, 'declared once')
  assert.deepEqual(pools, [])
  modules.page.set('particles', true)
  assert.deepEqual(pools, [pool])
  forget()
  assert.deepEqual(pools, [])
})

test('the release disposes the renderer’s particles and forgets them', () => {
  let disposed = 0
  const gpu = { particles: { dispose: () => void disposed++ } } as Pick<
    WebgpuPagesRuntime['gpu'],
    'particles'
  >
  assert.deepEqual([releaseParticles(gpu), releaseParticles(gpu)], [true, false], 'once held')
  assert.deepEqual([disposed, gpu.particles], [1, undefined])
})
