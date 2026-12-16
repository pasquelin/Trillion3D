// The geometry pool the budget hands a session: asked, held to a total and to the device's
// ceiling, and the texture pool beside it.
import { MIB } from '../../../../math/src/constants.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { sessionPools, worldPools } from './budget.ts'
import {
  DEFAULT_TEXTURE_POOL_BUDGET,
  DEFAULT_GEOMETRY_POOL_BUDGET,
} from '../../../../sdk-core/src/contracts/poolBudgets.ts'
import { BOUNCE_PROBE_BYTES } from '../memory/shadowBudgetBytes.ts'
import { NOTHING_HELD } from '../memory/budget.fixture.ts'
import { budget, FIXED, GIB } from './budget.fixture.ts'

/** A world's pools and the budget's handle over them. */
function pooled() {
  const pools = worldPools()
  return { pools, handle: budget(null, {}, pools) }
}

/** The handle of a world (`pooled`) whose session said the device's ceiling `geometryCeiling`
 *  with nothing held, and what that session was granted. */
function ceiled(geometryCeiling: number) {
  const { pools, handle } = pooled()
  const granted = sessionPools(pools).admitGpuMemory({ ...NOTHING_HELD, geometryCeiling })
  return { handle, granted }
}

test('the geometry pool asked is funded past the default, and held to what a set total leaves', () => {
  const { pools, handle } = pooled()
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
  const { handle } = pooled()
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
  const { handle } = pooled()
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
  const { pools, handle } = pooled()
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
  const { pools, handle } = pooled()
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
  const { pools, handle } = pooled()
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
  const { handle } = ceiled(0)
  assert.equal(handle.geometryPoolCeiling, 1)
  handle.geometryPool = handle.geometryPoolCeiling
  assert.equal(handle.geometryPool, 1)
})

test('a known ceiling holds the default geometry pool too, when none is asked', () => {
  const { handle, granted } = ceiled(256 * MIB)
  assert.equal(granted.geometryPoolBytes, 256 * MIB)
  assert.equal(handle.split.geometryPool, 256 * MIB)
  assert.equal(handle.geometryPool, 256 * MIB)
})
