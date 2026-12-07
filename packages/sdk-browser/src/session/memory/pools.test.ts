import test from 'node:test'
import assert from 'node:assert/strict'
import { geometryBudgetCeiling, geometryPoolFor } from './pools.ts'
import { DEFAULT_GEOMETRY_POOL_BUDGET } from '../../../../sdk-core/src/contracts/poolBudgets.ts'
import { MIB } from '../../../../math/src/constants.ts'

test('the geometry pool is a fixed byte reservoir, 512 MiB by default, the root cover beside it', () => {
  assert.equal(DEFAULT_GEOMETRY_POOL_BUDGET, 512 * MIB)
  const pool = geometryPoolFor({
    budgetBytes: DEFAULT_GEOMETRY_POOL_BUDGET,
    pageBytes: 1500,
    uniquePages: 1_000_000,
    rootPages: 300,
  })
  assert.equal(pool.slots, Math.floor((512 * MIB) / 1500) + 300)
  assert.equal(pool.allocatedBytes, pool.slots * 1500)
  assert.equal(pool.clamp, null)
})

test('the pool shrinks to the scene or the page cap, the root cover always beside it', () => {
  const small = geometryPoolFor({
    budgetBytes: 512 * MIB,
    pageBytes: 1500,
    uniquePages: 10,
    rootPages: 2,
  })
  assert.deepEqual([small.slots, small.clamp], [10, 'scene'])
  const capped = geometryPoolFor({
    budgetBytes: 512 * MIB,
    pageBytes: 1500,
    uniquePages: 10_000,
    rootPages: 2,
    maxResidentPages: 64,
  })
  assert.deepEqual([capped.slots, capped.clamp], [66, 'page-cap'])
  // An 8 MiB budget on 1,500-byte pages makes 5,592 slots, the 6,000 roots beside them.
  const roots = geometryPoolFor({
    budgetBytes: 8 * MIB,
    pageBytes: 1500,
    uniquePages: 20_000,
    rootPages: 6000,
  })
  assert.deepEqual([roots.slots, roots.clamp], [11_592, null])
  // A budget under one page holds the roots alone.
  const bare = geometryPoolFor({
    budgetBytes: 1000,
    pageBytes: 1500,
    uniquePages: 20_000,
    rootPages: 6000,
  })
  assert.deepEqual([bare.slots, bare.clamp], [6000, 'root-cover'])
  assert.throws(
    () => geometryPoolFor({ budgetBytes: 0, pageBytes: 1500, uniquePages: 10, rootPages: 1 }),
    /INVALID_GEOMETRY_POOL_BUDGET/,
  )
})

test('the pressure reads the slots the budget pays for, however few the scene takes', () => {
  // A scene of ten pages asking for all of them fills its own pool, never the budget: the
  // pressure is read against the pool's pages, whatever the scene.
  const at = (more: { uniquePages: number } & Partial<Parameters<typeof geometryPoolFor>[0]>) =>
    geometryPoolFor({ budgetBytes: 512 * MIB, pageBytes: 1500, rootPages: 2, ...more })
  const small = at({ uniquePages: 10 })
  assert.deepEqual([small.slots, small.budgetSlots], [10, Math.floor((512 * MIB) / 1500) + 2])
  const capped = at({ uniquePages: 10, maxResidentPages: 64 })
  assert.deepEqual([capped.slots, capped.budgetSlots], [10, 66])
  const limits = { maxBufferSize: 1 * MIB, maxStorageBufferBindingSize: 4 * MIB }
  const device = at({ uniquePages: 10, limits })
  assert.deepEqual([device.slots, device.budgetSlots], [10, 2 + Math.floor((MIB - 3000) / 1500)])
  // A scene past the budget: the slots the pool holds.
  const large = at({ uniquePages: 1_000_000 })
  assert.equal(large.budgetSlots, large.slots)
  const held = at({ uniquePages: 1_000_000, limits })
  assert.deepEqual([held.budgetSlots, held.clamp], [held.slots, 'device-limit'])
  // A catalogue held at its pages' own sizes, where the widest's slots would not fit the device:
  // the pool holds it all, so the requests are read against it all.
  const homes = at({ uniquePages: 2000, homeBytes: MIB / 2, limits })
  assert.deepEqual([homes.slots, homes.budgetSlots, homes.clamp], [2000, 2000, 'scene'])
})

test('only the device limit bounds the pool, and it refuses only when even the roots do not fit', () => {
  const limits = { maxBufferSize: 1 * MIB, maxStorageBufferBindingSize: 4 * MIB }
  const pool = geometryPoolFor({
    budgetBytes: 512 * MIB,
    pageBytes: 1024,
    uniquePages: 10_000,
    rootPages: 10,
    limits,
  })
  assert.deepEqual([pool.slots, pool.clamp], [1024, 'device-limit'])
  assert.throws(
    () =>
      geometryPoolFor({
        budgetBytes: 512 * MIB,
        pageBytes: 1024,
        uniquePages: 10_000,
        rootPages: 2000,
        limits,
      }),
    /GEOMETRY_POOL_DEVICE_LIMIT/,
  )
  // A root cover past the device's slots of the widest page, every page at its own size within
  // it: the pool holds them so, at any budget; refused only when even that does not fit.
  const cover = (budgetBytes: number, homeBytes: number) =>
    geometryPoolFor({
      budgetBytes,
      pageBytes: 1024,
      uniquePages: 3000,
      rootPages: 2000,
      homeBytes,
      limits,
    })
  const held = (pool: ReturnType<typeof cover>) => [pool.slots, pool.allocatedBytes, pool.clamp]
  assert.deepEqual(held(cover(512 * MIB, MIB / 2)), [3000, MIB / 2, 'scene'])
  assert.deepEqual(held(cover(MIB, MIB / 2)), [3000, MIB / 2, 'scene'])
  assert.throws(() => cover(MIB, MIB + 4), /GEOMETRY_POOL_DEVICE_LIMIT/)
})

test('a pool that holds the whole catalogue holds its pages at their own sizes, and no more', () => {
  const pool = (budgetBytes: number) =>
    geometryPoolFor({
      budgetBytes,
      pageBytes: 1500,
      uniquePages: 10,
      rootPages: 2,
      homeBytes: 4000,
    })
  assert.deepEqual([pool(512 * MIB).slots, pool(512 * MIB).allocatedBytes], [10, 4000])
  // Seven slots and the two roots for ten pages: fixed slots.
  assert.deepEqual([pool(7 * 1500).slots, pool(7 * 1500).allocatedBytes], [9, 9 * 1500])
  // Exactly the scene in slots of the widest page, the roots with them: the homes.
  assert.equal(pool(8 * 1500).allocatedBytes, 4000)
})

test('the geometry ceiling is what the device holds past the root region: a budget at it is drawn whole', () => {
  const pageBytes = 128 * 1024,
    rootPages = 10,
    rootBytes = 64 * 1024
  const limits = { maxBufferSize: 64 * MIB, maxStorageBufferBindingSize: 32 * MIB }
  const shape = { pageBytes, uniquePages: 10_000, rootPages, rootBytes, limits }
  const ceiling = geometryBudgetCeiling(
    { pageBytes, roots: { slots: rootPages, bytes: rootBytes } },
    limits,
  )
  // The binding less the roots' ten grains, in whole streaming slots.
  assert.equal(ceiling, Math.floor((32 * MIB - rootPages * rootBytes) / pageBytes) * pageBytes)
  const at = geometryPoolFor({ ...shape, budgetBytes: ceiling })
  assert.equal(at.clamp, null, 'the ceiling is reachable: no device limit')
  assert.ok(at.allocatedBytes <= 32 * MIB)
  assert.equal(
    geometryPoolFor({ ...shape, budgetBytes: ceiling + pageBytes }).clamp,
    'device-limit',
  )
  assert.equal(
    geometryBudgetCeiling({ pageBytes, roots: { slots: 1, bytes: pageBytes } }),
    Infinity,
  )
})
