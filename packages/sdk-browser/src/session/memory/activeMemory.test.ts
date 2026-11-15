import { DEFAULT_CACHED_BYTES } from '../../geometry/streaming/pageCache.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { geometryPoolFor } from './pools.ts'
import {
  DEFAULT_GEOMETRY_POOL_BUDGET,
  DEFAULT_TEXTURE_POOL_BUDGET,
} from '../../../../sdk-core/src/contracts/poolBudgets.ts'
import { laneCounts, poolEncoding } from '../../materials/texture/blockFormats.ts'
import { TILES_PER_LAYER } from '../../materials/texture/tiles.ts'
import { texturePoolFor } from '../../geometry/residency/memoryBudgets.ts'
import { defaultGpuBudget, splitMemoryBudget } from './memoryBudget.ts'
import { effectChainBytesAt } from '../../modules/effects/effectChainBytes.ts'
import type { ActiveGpuMemory } from './activeMemory.ts'
import { worldRootsFixture } from '../../geometry/hlod/worldRootsPages.fixture.ts'
import { SHADOW_POOL_BYTES, BOUNCE_PROBE_BYTES } from './shadowBudgetBytes.ts'
import { DEFAULT_GPU_BUDGET } from './budget.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

// The million-page/300-root pool fixture of pools.test.ts, using the actual floor rule.
const geometryMinimum = geometryPoolFor({
  budgetBytes: 1,
  pageBytes: 1500,
  uniquePages: 1_000_000,
  rootPages: 300,
}).allocatedBytes
// The asymmetric tail fixture of poolGrants.test.ts, using its real lane/layer rule.
const encoding = poolEncoding('bc7')
const textureMinimum = texturePoolFor(
  1,
  undefined,
  {
    color: { ...laneCounts(), lossless: 5000 },
    data: { ...laneCounts(), rgba: 20000 },
  },
  encoding.texelBytes,
  {
    color: { ...laneCounts(), lossless: 2 * TILES_PER_LAYER + 1 },
    data: laneCounts(),
  },
).allocatedBytes
const full: ActiveGpuMemory = {
  frameTargets: 1274573696,
  frameShare: 1274573696,
  shadowPool: SHADOW_POOL_BYTES,
  shadowReserve: 0,
  bounceProbes: BOUNCE_PROBE_BYTES,
  // What a chain holds at most on a 4K canvas (`effectChainBytesAt`): the passes' targets, the
  // bloom's images and the display finishing's.
  effectTargets: effectChainBytesAt(3840, 2160),
  geometryMinimum,
  textureMinimum,
}

test('active admission uses real pool floors and does not charge inactive fixed reservations', () => {
  const active = { ...full, shadowPool: 0, effectTargets: 0 }
  const split = splitMemoryBudget(DEFAULT_GPU_BUDGET, DEFAULT_CACHED_BYTES, undefined, active)
  assert.equal(split.shadowPool, 0)
  assert.equal(split.effectTargets, 0)
  assert.equal(split.frameTargets, active.frameTargets)
  assert.ok(split.geometryPool >= 1)
  assert.ok(split.texturePool >= textureMinimum)
  // The geometry pool's floor lies beside its budget, counted once.
  const pools = geometryMinimum + split.geometryPool + split.texturePool
  assert.ok(pools + active.frameTargets + active.bounceProbes <= DEFAULT_GPU_BUDGET)
})

// A root region past the geometry pool's default — the root grains of a city page's 2 190 signal
// meshes, merged cell by cell —: the budget keeps its default's streaming slots, the root region
// beside them, and the total counts both once. Where the budget was raised to the floor, the pool
// held the root region twice: 700 MiB of streaming slots beside 700 MiB of root grains.
test('a root region past the default: the geometry budget keeps its streaming slots, the region counted once', () => {
  const rooted = { budgetBytes: 1, pageBytes: 64 * 1024, uniquePages: 1_000_000, rootPages: 11_200 }
  const floor = geometryPoolFor(rooted).allocatedBytes
  assert.equal(floor, 700 * 2 ** 20, 'the root region alone')
  const active = { ...full, geometryMinimum: floor }
  const total = defaultGpuBudget(undefined, active)
  const split = splitMemoryBudget(total, DEFAULT_CACHED_BYTES, undefined, active)
  assert.equal(split.geometryPool, DEFAULT_GEOMETRY_POOL_BUDGET)
  const pool = geometryPoolFor({ ...rooted, budgetBytes: split.geometryPool })
  assert.equal(pool.allocatedBytes, floor + DEFAULT_GEOMETRY_POOL_BUDGET)
  assert.equal(total - defaultGpuBudget(undefined, { ...active, geometryMinimum: 0 }), floor)
})

test('the asymmetric real tail floor is admitted exactly or refused, never silently raised', () => {
  assert.equal(geometryMinimum, 450000)
  assert.equal(textureMinimum, 218103808)
  const active = { ...full, shadowPool: 0, effectTargets: 0, bounceProbes: 0 }
  const exact = active.frameTargets + geometryMinimum + textureMinimum
  const split = splitMemoryBudget(exact, DEFAULT_CACHED_BYTES, undefined, active)
  assert.equal(split.geometryPool, 1, 'a byte: the pool at its floor, which lies beside its budget')
  assert.equal(split.texturePool, textureMinimum)
  assert.throws(
    () => splitMemoryBudget(exact - 1, DEFAULT_CACHED_BYTES, undefined, active),
    /UNDER_MINIMUM/,
  )
})

// The effect reserve holds no extra scene target (#1483, `effectChainBytesAt`): the 4K
// reservations fall short with or without the frame's history, by the bytes named.
test('full 4K reservations expose the concrete tail-fixture shortfall instead of overcommitting', () => {
  const required = geometryMinimum + textureMinimum
  for (const frameTargets of [full.frameTargets, full.frameTargets - 265420800]) {
    const fixed = frameTargets + full.shadowPool + full.bounceProbes + full.effectTargets
    assert.throws(
      () =>
        splitMemoryBudget(DEFAULT_GPU_BUDGET, DEFAULT_CACHED_BYTES, undefined, {
          ...full,
          frameTargets,
        }),
      // Under the fixed shares the total is refused by them; past them, by the pools' floors.
      DEFAULT_GPU_BUDGET < fixed
        ? /GPU_BUDGET_UNDER_SHADOW_POOL/
        : new RegExp(
            `UNDER_MINIMUM: available=${DEFAULT_GPU_BUDGET - fixed}, required=${required}$`,
          ),
    )
  }
})

test('the default total of those 4K reservations funds them, each pool at its default', () => {
  const split = splitMemoryBudget(
    defaultGpuBudget(undefined, full),
    DEFAULT_CACHED_BYTES,
    undefined,
    full,
  )
  assert.equal(split.geometryPool, DEFAULT_GEOMETRY_POOL_BUDGET)
  assert.equal(split.texturePool, DEFAULT_TEXTURE_POOL_BUDGET)
})

test("shadows still to be made take the pools' room, never under their floors", () => {
  const active = { ...full, shadowPool: 0, effectTargets: 0, bounceProbes: 0 }
  const total = active.frameTargets + geometryMinimum + textureMinimum + 64 * 2 ** 20
  const free = splitMemoryBudget(total, DEFAULT_CACHED_BYTES, undefined, active)
  const reserved = { ...active, shadowReserve: 16 * 2 ** 20 }
  const less = splitMemoryBudget(total, DEFAULT_CACHED_BYTES, undefined, reserved)
  assert.equal(
    free.geometryPool + free.texturePool - less.geometryPool - less.texturePool,
    16 * 2 ** 20,
  )
  // More than the room: the pools at their floors, the frame never refused for it.
  const short = { ...active, shadowReserve: 2 ** 30 }
  const floors = splitMemoryBudget(total, DEFAULT_CACHED_BYTES, undefined, short)
  assert.deepEqual([floors.geometryPool, floors.texturePool], [1, textureMinimum])
})

test('invalid reservations cannot create artificial space in the global budget', () => {
  for (const value of [-1, NaN, Infinity, 0.5])
    assert.throws(
      () =>
        splitMemoryBudget(DEFAULT_GPU_BUDGET, DEFAULT_CACHED_BYTES, undefined, {
          ...full,
          frameTargets: value,
        }),
      /INVALID_GPU_RESERVATION/,
    )
})

test('the open-world fixture keeps the bundles a held HLOD 0 cell holds beside 4K history', () => {
  const { table } = worldRootsFixture()
  const held = table.hlod[0]
  const roots = held.reduce((count, bundle) => count + table.bundles[bundle].count, 0)
  const pageBytes = maxOf(table.bundles.map((bundle) => bundle.bytes / bundle.count))
  const floor = geometryPoolFor({
    budgetBytes: 1,
    pageBytes,
    uniquePages: table.pages.count,
    rootPages: roots,
  })
  const active = {
    ...full,
    geometryMinimum: floor.allocatedBytes,
    textureMinimum: 0,
    shadowPool: 0,
    effectTargets: 0,
  }
  const split = splitMemoryBudget(DEFAULT_GPU_BUDGET, DEFAULT_CACHED_BYTES, undefined, active)
  const pool = geometryPoolFor({
    budgetBytes: split.geometryPool,
    pageBytes,
    uniquePages: table.pages.count,
    rootPages: roots,
  })
  assert.equal(roots, 4, 'both bundles cell 0 holds: its root and the level 0 pages')
  assert.ok(pool.slots >= roots)
  const pools = active.geometryMinimum + split.geometryPool + split.texturePool
  assert.ok(pools + active.frameTargets + active.bounceProbes <= DEFAULT_GPU_BUDGET)
})
