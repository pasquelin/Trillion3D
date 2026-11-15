// A stop written while a world's session opens is honoured as it opens (`worldRuntime.ts`,
// `openedIn`; `WorldModules.opened`): no session was open to give back through, and the session's
// preparation made what the module held then. Once open, the session holds nothing of the effect
// kinds off, of the particles or of the guides whose module went off meanwhile; a world that says
// nothing holds what its preparation made. Each life's release reaches the open session alone, as
// the world's do (`worldParts.ts`): with none open, it gives back nothing.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { EffectChain, type EffectKind } from '../../../../sdk-core/src/world/effect/chain.ts'
import type { ParticlePool } from '../../../../sdk-core/src/modules/particles/engine.ts'
import { createEffectsGate, createEffectsLife } from '../../modules/effects/world/engine.ts'
import { createParticleSet } from '../../modules/particles/engine.ts'
import { createGuideSet, createGuidesLife } from '../../modules/guides/engine.ts'
import { families } from '../host/families.ts'
import { WorldClock } from './frames/worldClock.ts'
import { heldOpening, openedWith } from './worldOpening.fixture.ts'

/** The effect kinds, in the order the module lists its parts. */
const KINDS: readonly EffectKind[] = ['bloom', 'depthOfField', 'motionBlur', 'outline']

/** A world whose effects module switches its gate: its preparation asks the kinds the gate lets
 *  draw then, held until they arrive (`askEffectChain`); each release is said `open` or `none`. */
function effectsOpening(t: TestContext) {
  const gate = createEffectsGate(() => undefined)
  const held = new Set<EffectKind>()
  const releases: string[] = []
  const life = createEffectsLife(gate, new EffectChain(), (off) => {
    const open = world.runtime.explorer !== null
    releases.push(`${open ? 'open' : 'none'} ${off.length}`)
    if (open) for (const kind of off) held.delete(kind)
  })
  const world = heldOpening(t, { effects: life }, () => {
    for (const kind of KINDS) if (gate.kinds[kind]) held.add(kind)
  })
  return { world, held, releases }
}

/** What a world's session holds of a module, and how many releases reached it open. */
const sessionHolds = () => ({ held: false, released: 0 })
type Holds = ReturnType<typeof sessionHolds>

/** Gives back what the open session of `world` holds (`told`), as the engine's release does; none
 *  without a session open. */
function releaseIn(world: () => { runtime: { explorer: unknown } }, told: Holds) {
  if (world().runtime.explorer === null) return
  told.released++
  told.held = false
}

/** A world whose particles module runs one pool: its preparation makes the particles' step while a
 *  pool is attached (`askParticles`). */
function particlesOpening(t: TestContext) {
  t.mock.method(families.particles, 'get', () => undefined)
  const pools: ParticlePool[] = []
  const told = sessionHolds()
  const set = createParticleSet(pools, {
    quality: { get: () => 'max' },
    clock: new WorldClock(() => 0),
    beforeFrame: () => () => {},
    onFrame: () => () => {},
    invalidate: () => {},
    release: () => releaseIn(() => world, told),
  })
  const world = heldOpening(t, { particles: set.life }, () => void (told.held ||= pools.length > 0))
  set.handle.add({ capacity: 8, rate: 10 })
  return { world, told }
}

/** A world whose guides module draws one line: its preparation makes the guide pass while a guide
 *  is shown and the module draws them (`askGuidePass`). */
function guidesOpening(t: TestContext) {
  const guides = createGuideSet()
  const told = sessionHolds()
  const life = createGuidesLife(guides, () => releaseIn(() => world, told))
  const world = heldOpening(t, { guides: life }, () => {
    told.held ||= guides.vertexCount > 0 && world.modules.page.state('guides').enabled
  })
  guides.lines({ positions: [0, 0, -10, 1, 0, -10] })
  return { world, told }
}

test('the effects switched off while a session opens: once open, it holds none of their kinds', async (t) => {
  const { world, held, releases } = effectsOpening(t)
  await openedWith(world, () => world.modules.page.set('effects', false))
  assert.deepEqual([...held], [])
  // No session at the switch; every kind given back as it opened.
  assert.deepEqual(releases, ['none 4', 'open 4'])
})

test('a part switched off while a session opens: once open, it holds none of that kind', async (t) => {
  const { world, held, releases } = effectsOpening(t)
  await openedWith(world, () => world.modules.page.set('effects', { motionBlur: false }))
  assert.deepEqual([...held], ['bloom', 'depthOfField', 'outline'], 'the other kinds kept')
  assert.deepEqual(releases, ['none 1', 'open 1'])
})

test('a world that says nothing of its effects: its session opens holding what it asked, nothing given back', async (t) => {
  const { world, held, releases } = effectsOpening(t)
  await openedWith(world, () => {})
  assert.deepEqual([...held], [...KINDS])
  assert.equal(releases.length, 0)
})

test('the particles switched off while a session opens: once open, it holds none of them', async (t) => {
  const { world, told } = particlesOpening(t)
  await openedWith(world, () => world.modules.page.set('particles', false))
  assert.deepEqual([told.held, told.released], [false, 1], 'given back once, as it opened')
})

test('a world that says nothing of its particles: its session opens holding their step', async (t) => {
  const { world, told } = particlesOpening(t)
  await openedWith(world, () => {})
  assert.deepEqual([told.held, told.released], [true, 0])
})

test('the guides switched off while a session opens: once open, it holds no guide pass', async (t) => {
  const { world, told } = guidesOpening(t)
  await openedWith(world, () => world.modules.page.set('guides', false))
  assert.deepEqual([told.held, told.released], [false, 1], 'given back once, as it opened')
})

test('a world that says nothing of its guides: its session opens holding its guide pass', async (t) => {
  const { world, told } = guidesOpening(t)
  await openedWith(world, () => {})
  assert.deepEqual([told.held, told.released], [true, 0])
})
