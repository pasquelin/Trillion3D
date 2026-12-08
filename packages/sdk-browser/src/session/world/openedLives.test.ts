// A stop written while a world's session opens is honoured as it opens (`worldRuntime.ts`,
// `openedIn`; `WorldModules.opened`): no session was open to give back through, and the session's
// preparation made what the module held then. Once open, the session holds nothing of the effect
// kinds off, of the particles or of the guides whose module went off meanwhile; a world that says
// nothing holds what its preparation made. A session opened again gives back what its own
// preparation made, the first one left as it was; a module off before the opening has its
// preparation make nothing, and nothing held is given back. Each life's release reaches the open
// session alone, as the world's do (`worldParts.ts`): with none open, it gives back nothing; each is
// said with the rank of the opening it reached and what that session held then.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { EffectChain, type EffectKind } from '../../../../sdk-core/src/world/effect/chain.ts'
import type { ParticlePool } from '../../../../sdk-core/src/modules/particles/engine.ts'
import { createEffectsGate, createEffectsLife } from '../../modules/effects/world/engine.ts'
import { createParticleSet } from '../../modules/particles/engine.ts'
import { createGuideSet, createGuidesLife } from '../../modules/guides/engine.ts'
import { families } from '../host/families.ts'
import { WorldClock } from './frames/worldClock.ts'
import { heldOpening, openedWith, reopenedWith } from './worldOpening.fixture.ts'

/** The effect kinds, in the order the module lists its parts. */
const KINDS: readonly EffectKind[] = ['bloom', 'depthOfField', 'motionBlur', 'outline']

/** A world whose effects module switches its gate: each preparation asks the kinds the gate lets
 *  draw then, held until they arrive (`askEffectChain`); each release is said with the opening it
 *  reached (`none` without a session) and the number of the kinds it gave back that were held. */
function effectsOpening(t: TestContext) {
  const gate = createEffectsGate(() => undefined)
  const held = new Set<EffectKind>()
  const releases: string[] = []
  const life = createEffectsLife(gate, new EffectChain(), (off) => {
    const open = world.runtime.explorer !== null
    const had = off.filter((kind) => held.has(kind)).length
    releases.push(`${open ? world.given.length : 'none'} ${had}`)
    if (open) for (const kind of off) held.delete(kind)
  })
  const world = heldOpening(t, { effects: life }, () => {
    held.clear()
    for (const kind of KINDS) if (gate.kinds[kind]) held.add(kind)
  })
  return { world, held, releases }
}

/** What a world's session holds of a module, and each release that reached an open one: the rank
 *  of its opening, and whether it held something then. */
const sessionHolds = () => ({ held: false, reached: [] as string[] })
type Holds = ReturnType<typeof sessionHolds>
type Opened = { runtime: { explorer: unknown }; given: readonly unknown[] }

/** Gives back what the open session of `world` holds (`told`), as the engine's release does; none
 *  without a session open. */
function releaseIn(world: () => Opened, told: Holds) {
  if (world().runtime.explorer === null) return
  told.reached.push(`${world().given.length} ${told.held ? 'held' : 'empty'}`)
  told.held = false
}

/** A world whose particles module runs one pool: each preparation makes the particles' step while
 *  a pool is attached (`askParticles`). */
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
  const world = heldOpening(t, { particles: set.life }, () => void (told.held = pools.length > 0))
  set.handle.add({ capacity: 8, rate: 10 })
  return { world, told }
}

/** A world whose guides module draws one line: each preparation makes the guide pass while a guide
 *  is shown and the module draws them (`askGuidePass`). */
function guidesOpening(t: TestContext) {
  const guides = createGuideSet()
  const told = sessionHolds()
  const life = createGuidesLife(guides, () => releaseIn(() => world, told))
  const world = heldOpening(t, { guides: life }, () => {
    told.held = guides.vertexCount > 0 && world.modules.page.state('guides').enabled
  })
  guides.lines({ positions: [0, 0, -10, 1, 0, -10] })
  return { world, told }
}

type World = ReturnType<typeof effectsOpening>['world']

/** How a case opens a world's session: once, or twice, `during` written while the last opened. */
type Open = (world: World, during: () => void) => Promise<void>

/** The effects' cases: what is written before the opening and while it opens (none, the module or
 *  one part switched off), the kinds the open session holds, and each release (`effectsOpening`). */
const EFFECT_CASES: {
  name: string
  before?: (world: World) => void
  open: Open
  during: (world: World) => void
  held: readonly EffectKind[]
  releases: readonly string[]
  what?: string
}[] = [
  {
    // No session at the switch; every kind given back as it opened.
    name: 'the effects switched off while a session opens: once open, it holds none of their kinds',
    open: openedWith,
    during: (world) => world.modules.page.set('effects', false),
    held: [],
    releases: ['none 4', '1 4'],
  },
  {
    name: 'a part switched off while a session opens: once open, it holds none of that kind',
    open: openedWith,
    during: (world) => world.modules.page.set('effects', { motionBlur: false }),
    held: ['bloom', 'depthOfField', 'outline'],
    releases: ['none 1', '1 1'],
  },
  {
    name: 'a world that says nothing of its effects: its session opens holding what it asked, nothing given back',
    open: openedWith,
    during: () => {},
    held: KINDS,
    releases: [],
  },
  {
    name: 'the effects switched off while a session opens again: that session gives them back, once',
    open: reopenedWith,
    during: (world) => world.modules.page.set('effects', false),
    held: [],
    releases: ['none 4', '2 4'],
    what: 'the first session never reached',
  },
  {
    name: 'the effects switched off before a session opens: its preparation asks none, none given back',
    before: (world) => world.modules.page.set('effects', false),
    open: openedWith,
    during: () => {},
    held: [],
    releases: ['none 0', '1 0'],
    what: 'nothing held to give back',
  },
]

for (const { name, before, open, during, held: kept, releases: said, what } of EFFECT_CASES)
  test(name, async (t) => {
    const { world, held, releases } = effectsOpening(t)
    before?.(world)
    await open(world, () => during(world))
    assert.deepEqual([...held], [...kept])
    assert.deepEqual(releases, [...said], what)
  })

/** The modules whose open session holds one thing of theirs — the particles' step, the guides'
 *  pass —, how a world of each opens, and the words each case of theirs is named with. */
const ONE_HELD = [
  {
    module: 'particles',
    opening: particlesOpening,
    holds: 'none of them',
    holding: 'their step',
    back: 'gives them back',
    none: 'makes none',
  },
  {
    module: 'guides',
    opening: guidesOpening,
    holds: 'no guide pass',
    holding: 'its guide pass',
    back: 'gives its pass back',
    none: 'makes no pass',
  },
] as const

for (const { module, opening, holds, holding, back, none } of ONE_HELD) {
  const off = (world: World) => world.modules.page.set(module, false)
  const cases: {
    name: string
    before?: (world: World) => void
    open: Open
    during: (world: World) => void
    told: [boolean, string[]]
    what?: string
  }[] = [
    {
      name: `the ${module} switched off while a session opens: once open, it holds ${holds}`,
      open: openedWith,
      during: off,
      told: [false, ['1 held']],
      what: 'given back once, as it opened',
    },
    {
      name: `a world that says nothing of its ${module}: its session opens holding ${holding}`,
      open: openedWith,
      during: () => {},
      told: [true, []],
    },
    {
      name: `the ${module} switched off while a session opens again: that session ${back}, once`,
      open: reopenedWith,
      during: off,
      told: [false, ['2 held']],
      what: 'the first session never reached',
    },
    {
      name: `the ${module} switched off before a session opens: its preparation ${none}, none given back`,
      before: off,
      open: openedWith,
      during: () => {},
      told: [false, ['1 empty']],
    },
  ]
  for (const { name, before, open, during, told: expected, what } of cases)
    test(name, async (t) => {
      const { world, told } = opening(t)
      before?.(world)
      await open(world, () => during(world))
      assert.deepEqual([told.held, told.reached], expected, what)
    })
}
