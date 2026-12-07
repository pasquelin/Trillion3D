import { MIB } from '../../../../math/src/constants.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { sessionPools, worldBudget, worldPools, type Pools } from './budget.ts'
import {
  DEFAULT_TEXTURE_POOL_BUDGET,
  DEFAULT_GEOMETRY_POOL_BUDGET,
} from '../../../../sdk-core/src/contracts/poolBudgets.ts'
import { DEFAULT_CACHED_BYTES } from '../../geometry/streaming/pageCache.ts'
import { DEFAULT_PHYSICS_BUDGET } from '../../../../sdk-core/src/physics/index.ts'
import { createBounceCascades } from '../../../../sdk-core/src/bounce/cascades.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { tableBytes, tableExtent } from '../../lighting/bounce/atlas.ts'
import { pagedShadowLayout } from '../../lighting/shadows/pagedShadow/layout.ts'
import { poolSliceBytes } from '../../lighting/shadows/pagedShadow/layoutBytes.ts'
import { SHADOW_POOL_BYTES, BOUNCE_PROBE_BYTES } from '../memory/shadowBudgetBytes.ts'
import { DEFAULT_GPU_BUDGET, EFFECT_TARGET_BYTES } from '../memory/budget.fixture.ts'
import { NOTHING_HELD } from '../memory/memoryBudget.ts'

const budget = (
  frame: Partial<FrameMetrics> | null,
  asked: Omit<Pools, 'pageCache'> = {},
  pools: Pools = Object.assign(worldPools(), asked),
) =>
  worldBudget(
    pools,
    { explorer: null },
    { last: frame as FrameMetrics | null },
    {
      ...DEFAULT_PHYSICS_BUDGET,
    },
  )

test('texturePool falls back to the asked budget while no pool was published', () => {
  assert.equal(budget({ texturePoolBytes: null }, { texturePool: 4096 }).texturePool, 4096)
  assert.equal(budget({ texturePoolBytes: null }).texturePool, DEFAULT_TEXTURE_POOL_BUDGET)
  assert.equal(budget(null).texturePool, DEFAULT_TEXTURE_POOL_BUDGET)
})

test('texturePool reads what the last frame held', () => {
  assert.equal(budget({ texturePoolBytes: 2048 }, { texturePool: 4096 }).texturePool, 2048)
})

test('the budget keeps no envelope for raycast trees: a ray is traced on the GPU, no tree kept', () => {
  assert.equal('raycastTrees' in budget(null), false)
})

test("the default totals split into each pool's own default", () => {
  const handle = budget(null)
  assert.equal(handle.gpu, DEFAULT_GPU_BUDGET)
  assert.equal(handle.cpu, DEFAULT_CACHED_BYTES)
  assert.deepEqual(handle.split, {
    shadowPool: SHADOW_POOL_BYTES,
    bounceProbes: BOUNCE_PROBE_BYTES,
    // No session holds a cut yet: its tables are funded as they are made.
    cutTables: 0,
    effectTargets: EFFECT_TARGET_BYTES,
    // Nothing live beside the pools without a session; the shares' one sum, funded first.
    frameTargets: 0,
    fixed: SHADOW_POOL_BYTES + BOUNCE_PROBE_BYTES + EFFECT_TARGET_BYTES,
    geometryPool: DEFAULT_GEOMETRY_POOL_BUDGET,
    texturePool: DEFAULT_TEXTURE_POOL_BUDGET,
    pageCache: DEFAULT_CACHED_BYTES,
  })
  assert.equal(handle.geometryPool, DEFAULT_GEOMETRY_POOL_BUDGET)
})

// The share's bytes are held to the maps they stand for by `shadowBudgetBytes.test.ts`.
test("the shadow share is one sun's maps at the default pool, split as declared", () => {
  const layout = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 63, sunMapCapacity: 18 })
  // One page-table row; 4096 pool pages a slice, each slice one 256 MiB buffer.
  assert.equal(layout.pageTableRows, 1)
  assert.equal(layout.poolPages, 4096)
  assert.equal(poolSliceBytes(layout), 2 ** 28)
  assert.equal(budget(null).split.shadowPool, SHADOW_POOL_BYTES)
})

test("the CPU total is the page cache's, whole: no shadow table is mirrored on the host", () => {
  for (const total of [1, DEFAULT_CACHED_BYTES, 4096 * MIB])
    assert.equal(budget(null, { cpu: total }).split.pageCache, total, `${total}`)
})

const FIXED = SHADOW_POOL_BYTES + BOUNCE_PROBE_BYTES + EFFECT_TARGET_BYTES

test('a GPU total redraws every pool by the split, and the pools never sum past it', () => {
  for (const total of [FIXED + 2 * MIB, FIXED + 300 * MIB, 8192 * MIB]) {
    const pools = worldPools()
    const handle = budget(null, {}, pools)
    handle.gpu = total
    const { shadowPool, bounceProbes, geometryPool, texturePool } = handle.split
    assert.ok(shadowPool + bounceProbes + geometryPool + texturePool <= total, `${total}`)
    // The total alone is kept: the pools are read from its split, never written back as asked.
    assert.deepEqual({ ...pools, pageCache: undefined }, { gpu: total, pageCache: undefined })
    assert.deepEqual([handle.geometryPool, handle.texturePool], [geometryPool, texturePool])
    // A pool set alone stays within what the total leaves it.
    handle.geometryPool = DEFAULT_GEOMETRY_POOL_BUDGET
    handle.texturePool = DEFAULT_TEXTURE_POOL_BUDGET
    assert.ok(FIXED + handle.geometryPool + handle.texturePool! <= total, `${total}`)
  }
})

// A total below the fixed shares (the shadows' and the bounce probes') is refused and leaves the
// one in place; the least total accepted never lets the pools sum past it. The shadows' share
// itself is held by `shadowBudgetBytes.test.ts`.
test('totals below the fixed shares are refused, and the least one never overflows', () => {
  for (const total of [64 * MIB, 256 * MIB, 511 * MIB, FIXED - 1]) {
    const pools = worldPools()
    const handle = budget(null, {}, pools)
    assert.throws(() => (handle.gpu = total), /GPU_BUDGET_UNDER_SHADOW_POOL/, `${total}`)
    assert.equal(handle.gpu, DEFAULT_GPU_BUDGET, 'a refused total leaves the one in place')
    assert.equal(pools.gpu, undefined)
  }
  const least = budget(null, { gpu: FIXED + 2 }).split
  const { shadowPool: shadows, bounceProbes: probes, geometryPool: g, texturePool: t } = least
  assert.ok(shadows + probes + g + t <= FIXED + 2)
})

test('the GPU total counts the bounce probes as their table holds them, before the pools', () => {
  // The table that names the probe of each cell, whatever the scene: a city's and a room's weigh the same.
  for (const bounds of [
    [0, 0, 0, 8000, 300, 8000],
    [0, 0, 0, 6, 3, 6],
  ]) {
    const { levels, cells } = createBounceCascades(bounds)
    assert.equal(tableBytes(tableExtent(levels.length * cells)), BOUNCE_PROBE_BYTES)
  }
  for (const total of [DEFAULT_GPU_BUDGET, FIXED + 8 * MIB]) {
    const handle = budget(null, { gpu: total })
    const { shadowPool, bounceProbes, geometryPool, texturePool } = handle.split
    assert.equal(bounceProbes, BOUNCE_PROBE_BYTES)
    assert.ok(shadowPool + bounceProbes + geometryPool + texturePool <= total, `${total}`)
  }
})

test('a total the rule cannot take is refused by name and changes nothing', () => {
  const pools = worldPools()
  const handle = budget(null, {}, pools)
  assert.throws(() => (handle.gpu = 0), /INVALID_GPU_BUDGET/)
  // The shadows never shrink: a total under the pool they take is refused, never squeezed.
  assert.throws(() => (handle.gpu = SHADOW_POOL_BYTES - 1), /GPU_BUDGET_UNDER_SHADOW_POOL/)
  assert.equal(handle.split.shadowPool, SHADOW_POOL_BYTES)
  assert.throws(() => (handle.cpu = 1.5), /INVALID_CPU_BUDGET/)
  assert.throws(() => (handle.cpu = 0), /INVALID_CPU_BUDGET/)
  assert.deepEqual({ ...pools, pageCache: undefined }, { pageCache: undefined })
  assert.equal(pools.pageCache.cpuBytes, DEFAULT_CACHED_BYTES)
  handle.cpu = 64 * MIB
  assert.equal(handle.split.pageCache, 64 * MIB)
})

test("a CPU total applies live to the world's page cache, the one every session reads through", () => {
  const pools = worldPools()
  const handle = budget(null, {}, pools)
  const page = new Uint8Array(MIB)
  const urls = Array.from({ length: 8 }, (_, i) => `p${i}`)
  for (const url of urls) pools.pageCache.put(url, page)
  handle.cpu = 3 * MIB
  assert.equal(pools.pageCache.cpuBytes, 3 * MIB)
  // No session reads: pages leave oldest first, at once, not at the next scene load.
  assert.deepEqual(
    urls.filter((url) => pools.pageCache.page(url)),
    ['p5', 'p6', 'p7'],
  )
  // Every session the world opens — a reopen after a device loss among them — reads this cache.
  assert.equal(sessionPools(pools).pageCache, pools.pageCache)
  assert.equal(sessionPools(pools).pageCache, sessionPools(pools).pageCache)
})

const GIB = 1024 * MIB

test('the geometry pool asked is funded past the default, and held to what a set total leaves', () => {
  const pools = worldPools()
  const handle = budget(null, {}, pools)
  // Under the default total, a pool past the default is funded, not clamped to it.
  handle.geometryPool = GIB
  assert.equal(handle.geometryPool, GIB)
  assert.equal(handle.split.geometryPool, GIB, 'the default total funds the pool asked')
  assert.equal(sessionPools(pools).admitGpuMemory(NOTHING_HELD).geometryPoolBytes, GIB)
  // A total the page set holds it to what the total leaves.
  const total = budget(null, { gpu: FIXED + 1536 * MIB })
  total.geometryPool = GIB
  assert.equal(total.geometryPool, 1024 * MIB, 'within 1536 MiB less the texture pool’s 512')
  total.geometryPool = 2 * GIB
  assert.equal(total.geometryPool, 1024 * MIB)
})

test('the split never caps the geometry pool by what it gave before', () => {
  // Nothing asked: a small total, then a large one, gives the default again, never the small share.
  const pools = worldPools()
  const handle = budget(null, {}, pools)
  handle.gpu = FIXED + 200 * MIB
  assert.ok(handle.split.geometryPool < 200 * MIB)
  handle.gpu = FIXED + 4 * GIB
  assert.equal(handle.split.geometryPool, DEFAULT_GEOMETRY_POOL_BUDGET)
  assert.equal(handle.geometryPool, DEFAULT_GEOMETRY_POOL_BUDGET)
  // A canvas declared redraws by the same rule.
  handle.gpu = FIXED + 200 * MIB
  handle.canvas = { width: 3840, height: 2160 }
  handle.gpu = FIXED + 4 * GIB
  assert.equal(handle.split.geometryPool, DEFAULT_GEOMETRY_POOL_BUDGET)
  // Asked once: the pool asked comes back whole once a total holds it again.
  handle.geometryPool = GIB
  handle.gpu = FIXED + 200 * MIB
  assert.ok(handle.geometryPool < 200 * MIB)
  handle.gpu = FIXED + 4 * GIB
  assert.equal(handle.split.geometryPool, GIB)
  assert.equal(handle.geometryPool, GIB)
  // Set once with nothing asked, the total leaves the pool free to be asked past the default.
  const once = budget(null, { gpu: FIXED + 4 * GIB })
  once.geometryPool = 2 * GIB
  assert.equal(once.geometryPool, 2 * GIB)
  assert.equal(once.split.geometryPool, 2 * GIB)
})

test('a geometry pool is whole bytes above zero, written or given at the world’s creation', () => {
  const pools = worldPools()
  const handle = budget(null, {}, pools)
  handle.geometryPool = GIB
  for (const bytes of [0, -5, 1.5, Number.NaN, Infinity]) {
    assert.throws(() => (handle.geometryPool = bytes), /INVALID_GEOMETRY_POOL_BUDGET/, `${bytes}`)
    assert.equal(handle.geometryPool, GIB, `${bytes}: the pool asked before stands`)
  }
  handle.geometryPool = 1
  assert.equal(handle.geometryPool, 1, 'a byte, the least pool')
  for (const bytes of [0, -1, Number.NaN, Infinity]) {
    assert.throws(() => worldPools({ geometryPoolBytes: bytes }), /INVALID_GEOMETRY_POOL_BUDGET/)
    assert.throws(() => worldPools({ texturePoolBytes: bytes }), /INVALID_TEXTURE_POOL_BUDGET/)
  }
  // The texture pool's the same: refused by name, never handed on.
  for (const bytes of [0, -5, Number.NaN, Infinity])
    assert.throws(() => (handle.texturePool = bytes), /INVALID_TEXTURE_POOL_BUDGET/, `${bytes}`)
})

test('the device’s ceiling, once a session says it, holds the pool asked and is the ceiling read', () => {
  const pools = worldPools()
  const handle = budget(null, {}, pools)
  assert.equal(handle.geometryPoolCeiling, Infinity, 'no device yet: none known')
  // Asked before any device: kept as asked, the device unknown.
  handle.geometryPool = 64 * GIB
  assert.equal(handle.geometryPool, 64 * GIB)
  // A session on a device whose binding leaves 2 GiB to the streaming slots beside its roots.
  const granted = sessionPools(pools).admitGpuMemory({ ...NOTHING_HELD, geometryCeiling: 2 * GIB })
  assert.equal(granted.geometryPoolBytes, 2 * GIB, 'granted what the device holds')
  assert.equal(handle.geometryPoolCeiling, 2 * GIB)
  assert.equal(handle.geometryPool, 2 * GIB, 'the pool asked brought back to the device')
  assert.equal(handle.split.geometryPool, 2 * GIB)
  assert.equal(
    handle.gpu,
    FIXED + 2 * GIB + DEFAULT_TEXTURE_POOL_BUDGET,
    'funds what the device holds',
  )
  handle.geometryPool = 3 * GIB
  assert.equal(handle.geometryPool, 2 * GIB)
  // The ceiling is that session's: the pool asked stays as asked, a later session on another scene
  // reads none until it says its own.
  assert.equal(pools.geometryPool, 3 * GIB, 'the ask is never the ceiling')
  const next = sessionPools(pools)
  assert.equal(handle.geometryPoolCeiling, Infinity, 'a new session has said none yet')
  assert.equal(handle.geometryPool, 3 * GIB)
  // A device whose binding the roots alone fill leaves the streaming slots a byte, the ask whole.
  assert.equal(next.admitGpuMemory({ ...NOTHING_HELD, geometryCeiling: 0 }).geometryPoolBytes, 1)
  assert.equal(pools.geometryPool, 3 * GIB)
})

test('a pool written takes the room the other pool is drawn at, not the one it was asked at', () => {
  // The texture pool asked at 512 MiB under a large total, then the total cut to 300 MiB: the
  // texture pool is drawn at its 150 MiB share, and the geometry pool may take the rest.
  const handle = budget(null)
  handle.gpu = FIXED + 2 * GIB
  handle.texturePool = 512 * MIB
  handle.gpu = FIXED + 300 * MIB
  handle.geometryPool = 100 * MIB
  assert.equal(handle.geometryPool, 100 * MIB)
  const other = budget(null)
  other.gpu = FIXED + 2 * GIB
  other.geometryPool = GIB
  other.gpu = FIXED + 300 * MIB
  other.texturePool = 100 * MIB
  assert.equal(other.texturePool, 100 * MIB)
})

test('under a total the page set, a session opens on the pools as drawn, never past their share', () => {
  const pools = worldPools()
  const handle = budget(null, {}, pools)
  handle.gpu = FIXED + 200 * MIB
  // Nothing asked: the shares, not the defaults the session would take of itself.
  const opened = sessionPools(pools)
  assert.deepEqual(
    [opened.geometryPoolBytes, opened.texturePoolBytes],
    [handle.split.geometryPool, handle.split.texturePool],
  )
  assert.ok(opened.geometryPoolBytes! + opened.texturePoolBytes! <= 200 * MIB)
  // Asked past the share before the total was cut: the share.
  const asked = worldPools({ geometryPoolBytes: GIB, texturePoolBytes: 512 * MIB })
  const cut = budget(null, {}, asked)
  cut.gpu = FIXED + 200 * MIB
  const reopened = sessionPools(asked)
  assert.deepEqual(
    [reopened.geometryPoolBytes, reopened.texturePoolBytes],
    [cut.split.geometryPool, cut.split.texturePool],
  )
  // The default total funds the pools asked: a session opens on them as asked.
  assert.equal(sessionPools(worldPools({ geometryPoolBytes: GIB })).geometryPoolBytes, GIB)
})

test('a session reopens on a total the page set against what the last session held', () => {
  // The last session held fewer shadows and a smaller chain than the shares a split reserves: a
  // total between the two was taken against what it held, and a session reopened on it opens.
  const held = {
    ...NOTHING_HELD,
    shadowPool: 100 * MIB,
    bounceProbes: BOUNCE_PROBE_BYTES,
    effectTargets: 10 * MIB,
  }
  const pools = worldPools()
  const handle = budget(null, {}, pools)
  sessionPools(pools).admitGpuMemory(held)
  const total = 100 * MIB + BOUNCE_PROBE_BYTES + 10 * MIB + 200 * MIB
  assert.ok(total < FIXED, 'under the shares a split reserves')
  handle.gpu = total
  // Under the shares a split reserves with nothing held, it opens on the pools asked (none here),
  // which its first admission bounds to the total.
  const reopened = sessionPools(pools)
  assert.deepEqual([reopened.geometryPoolBytes, reopened.texturePoolBytes], [undefined, undefined])
  assert.ok(handle.geometryPool > 0, 'the budget still reads its pools')
  const granted = reopened.admitGpuMemory(held)
  assert.ok(granted.geometryPoolBytes + granted.texturePoolBytes <= 200 * MIB)
})

test('a device whose roots fill its binding says a ceiling of a byte, which a write takes', () => {
  const pools = worldPools()
  const handle = budget(null, {}, pools)
  sessionPools(pools).admitGpuMemory({ ...NOTHING_HELD, geometryCeiling: 0 })
  assert.equal(handle.geometryPoolCeiling, 1)
  handle.geometryPool = handle.geometryPoolCeiling
  assert.equal(handle.geometryPool, 1)
})

test('a known ceiling holds the default geometry pool too, when none is asked', () => {
  const pools = worldPools()
  const handle = budget(null, {}, pools)
  const granted = sessionPools(pools).admitGpuMemory({
    ...NOTHING_HELD,
    geometryCeiling: 256 * MIB,
  })
  assert.equal(granted.geometryPoolBytes, 256 * MIB)
  assert.equal(handle.split.geometryPool, 256 * MIB)
  assert.equal(handle.geometryPool, 256 * MIB)
})
