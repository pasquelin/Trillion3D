// A session's pools are those of its first admission (`sessionPools`): a byte the frame frees later
// stays free, never handed to a pool; they shrink when room runs short and come back up to that
// grant, and only a pool the page asks passes it. By default, the frame's share and an effect chain
// past its reserve are funded before them (`defaultGpuBudget`), and no allocation is held to the
// total: only a total the page sets is the session's ceiling. The geometry pool's share holds its
// floor beside its budget, the streaming slots it pays for (`admittedPools`): a grant of it is that
// share less its floor.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sessionPools, worldBudget, worldPools, type Pools } from './budget.ts'
import { DEFAULT_PHYSICS_BUDGET } from '../../../../sdk-core/src/physics/options.ts'
import type { ActiveGpuMemory } from '../memory/activeMemory.ts'
import { DEFAULT_BUDGET_CANVAS, defaultGpuBudget } from '../memory/memoryBudget.ts'
import { effectTargetReserve } from '../memory/effectReserve.ts'
import { SHADOW_POOL_BYTES } from '../memory/shadowBudgetBytes.ts'
import {
  DEFAULT_GEOMETRY_POOL_BUDGET,
  DEFAULT_TEXTURE_POOL_BUDGET,
} from '../../../../sdk-core/src/contracts/poolBudgets.ts'

const MiB = 2 ** 20
/** The GPU total the world reads (`world.budget.gpu`): the default one, beside what the session
 *  last held, unless the page set it. */
const totalOf = (world: Pools) =>
  worldBudget(world, { explorer: null }, { last: null }, { ...DEFAULT_PHYSICS_BUDGET }).gpu
/** A session holding `frameTargets` beside 400 MiB of shadows, its pools' floors 64 and 32 MiB. */
const holding = (frameTargets: number, more: Partial<ActiveGpuMemory> = {}): ActiveGpuMemory => ({
  frameTargets,
  frameShare: frameTargets,
  shadowPool: 400 * MiB,
  shadowReserve: 0,
  bounceProbes: 0,
  effectTargets: 0,
  geometryMinimum: 64 * MiB,
  textureMinimum: 32 * MiB,
  ...more,
})

test('a byte the frame frees stays free: the pools keep their first grant', () => {
  const world = Object.assign(worldPools(), { gpu: 2048 * MiB })
  const { admitGpuMemory } = sessionPools(world)
  assert.equal(admitGpuMemory.limit(), 2048 * MiB, 'the total the page set is the ceiling')
  const first = admitGpuMemory(holding(1200 * MiB))
  // 448 MiB for the pools: 224 each, the geometry pool's 64 MiB floor beside its 160.
  assert.deepEqual(first, { geometryPoolBytes: 160 * MiB, texturePoolBytes: 224 * MiB })
  assert.deepEqual(admitGpuMemory(holding(1000 * MiB)), first, '200 MiB freed, none to a pool')
  // Room short: they shrink as ever, then come back up to the grant, never past it.
  const short = admitGpuMemory(holding(1400 * MiB))
  assert.deepEqual(short, { geometryPoolBytes: 60 * MiB, texturePoolBytes: 124 * MiB })
  assert.deepEqual(admitGpuMemory(holding(900 * MiB)), first)
})

test('only a pool the page asks passes the first grant', () => {
  const world = Object.assign(worldPools(), { gpu: 2048 * MiB })
  const { admitGpuMemory } = sessionPools(world)
  admitGpuMemory(holding(1200 * MiB))
  world.geometryPool = 250 * MiB
  const asked = admitGpuMemory(holding(1000 * MiB))
  assert.equal(asked.geometryPoolBytes, 250 * MiB, 'asked, within the split')
  assert.equal(asked.texturePoolBytes, 224 * MiB, 'the other kept at its grant')
})

test('a new session is granted again', () => {
  const world = Object.assign(worldPools(), { gpu: 2048 * MiB })
  sessionPools(world).admitGpuMemory(holding(1200 * MiB))
  const reopened = sessionPools(world).admitGpuMemory(holding(1000 * MiB))
  assert.deepEqual(reopened, { geometryPoolBytes: 260 * MiB, texturePoolBytes: 324 * MiB })
})

/** `holding` the shadows' share exactly: `defaultGpuBudget` takes the larger of it and what is held. */
const atShare = (frameTargets: number, more: Partial<ActiveGpuMemory> = {}) =>
  holding(frameTargets, { shadowPool: SHADOW_POOL_BYTES, ...more })

test('the default total funds the frame share and a chain past its reserve before the pools', () => {
  const world = worldPools()
  const { admitGpuMemory } = sessionPools(world)
  assert.equal(totalOf(world), defaultGpuBudget(), 'before any admission: the shares')
  const reserve = effectTargetReserve(DEFAULT_BUDGET_CANVAS)
  const active = atShare(1100 * MiB, { frameShare: 1180 * MiB, effectTargets: reserve + 10 * MiB })
  const pools = admitGpuMemory(active)
  // The geometry pool's floor too, beside its default.
  const floor = active.geometryMinimum
  assert.equal(totalOf(world), defaultGpuBudget() + 1180 * MiB + 10 * MiB + floor)
  assert.deepEqual(pools, {
    geometryPoolBytes: DEFAULT_GEOMETRY_POOL_BUDGET,
    texturePoolBytes: DEFAULT_TEXTURE_POOL_BUDGET,
  })
  // A chain within its reserve adds nothing.
  admitGpuMemory(atShare(1100 * MiB, { frameShare: 1180 * MiB, effectTargets: reserve - MiB }))
  assert.equal(totalOf(world), defaultGpuBudget() + 1180 * MiB + floor)
})

test('by default no allocation is held to the total: the default one is never a ceiling', () => {
  const { admitGpuMemory } = sessionPools(worldPools())
  assert.equal(admitGpuMemory.limit(), undefined, 'before any admission')
  admitGpuMemory(atShare(1100 * MiB))
  assert.equal(admitGpuMemory.limit(), undefined, 'once the session holds its frame')
})

// A geometry floor past the pool's default — a root region of 700 MiB — is funded beside the
// default's streaming slots, the budget kept at them: where the budget was raised to the floor, the
// pool held 700 MiB of streaming slots beside the 700 MiB of its root region.
test("a scene whose floors pass the pools' defaults: the default total funds them", () => {
  const world = worldPools()
  const { admitGpuMemory } = sessionPools(world)
  const floors = { geometryMinimum: 700 * MiB, textureMinimum: 600 * MiB }
  const pools = admitGpuMemory(atShare(1100 * MiB, floors))
  assert.equal(totalOf(world), defaultGpuBudget() + 1100 * MiB + (700 + 600 - 512) * MiB)
  assert.deepEqual(pools, {
    geometryPoolBytes: DEFAULT_GEOMETRY_POOL_BUDGET,
    texturePoolBytes: 600 * MiB,
  })
})

test('shadows still to be made past their share: the default total funds them, pools whole', () => {
  const world = worldPools()
  const { admitGpuMemory } = sessionPools(world)
  // Held and reserved, the shadows come to 100 MiB past the share the default total holds for them.
  const pools = admitGpuMemory(
    holding(1100 * MiB, { shadowPool: 80 * MiB, shadowReserve: SHADOW_POOL_BYTES + 20 * MiB }),
  )
  assert.equal(totalOf(world) - defaultGpuBudget(), 1100 * MiB + 100 * MiB + 64 * MiB)
  assert.deepEqual(pools, {
    geometryPoolBytes: DEFAULT_GEOMETRY_POOL_BUDGET,
    texturePoolBytes: DEFAULT_TEXTURE_POOL_BUDGET,
  })
})

// By default, what the session holds beside its pools past the frame's share — its scene's own
// buffers — is funded too: the total never falls under what is held, and the pools keep their
// defaults. A total the page sets presses them instead.
test('by default what is held past the frame share is funded: pools whole, total over the held', () => {
  const world = worldPools()
  const { admitGpuMemory } = sessionPools(world)
  const active = holding(1100 * MiB, { frameShare: 300 * MiB })
  assert.deepEqual(admitGpuMemory(active), {
    geometryPoolBytes: DEFAULT_GEOMETRY_POOL_BUDGET,
    texturePoolBytes: DEFAULT_TEXTURE_POOL_BUDGET,
  })
  const held = active.frameTargets + active.shadowPool + 2 * DEFAULT_GEOMETRY_POOL_BUDGET
  assert.ok(totalOf(world) >= held, `${totalOf(world)} >= ${held}`)
  const set = sessionPools(Object.assign(worldPools(), { gpu: 2048 * MiB }))
  assert.ok(set.admitGpuMemory(active).geometryPoolBytes < DEFAULT_GEOMETRY_POOL_BUDGET)
})

// The texture pool's floor lies within its budget: the grant rises to it. The geometry pool's lies
// beside: its grant is pressed into the share less the floor (648 MiB: 324 each, 300 of the
// geometry pool's beside its 24).
test('a held grant is never under a floor risen since, nor a pool past its share', () => {
  const world = Object.assign(worldPools(), { gpu: 2048 * MiB })
  const { admitGpuMemory } = sessionPools(world)
  admitGpuMemory(holding(1200 * MiB))
  const floors = { geometryMinimum: 300 * MiB, textureMinimum: 300 * MiB }
  const risen = admitGpuMemory(holding(1000 * MiB, floors))
  assert.deepEqual(risen, { geometryPoolBytes: 24 * MiB, texturePoolBytes: 300 * MiB })
  // A geometry floor of 200 MiB beside a share of 174 MiB that holds the grant: the grant held,
  // never raised to the floor, which lies beside it.
  const beside = admitGpuMemory(holding(900 * MiB, { geometryMinimum: 200 * MiB }))
  assert.deepEqual(beside, { geometryPoolBytes: 160 * MiB, texturePoolBytes: 224 * MiB })
})

test("a session opens on its own holdings, not the last session's", () => {
  const world = worldPools()
  sessionPools(world).admitGpuMemory(holding(4000 * MiB))
  sessionPools(world)
  assert.equal(totalOf(world), defaultGpuBudget())
})
