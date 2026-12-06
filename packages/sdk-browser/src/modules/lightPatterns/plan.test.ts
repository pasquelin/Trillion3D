// The plan of the light patterns (`planLightPatterns`): under a limit the lights are taken nearest the eye first, walked again at
// each image, but a material keeps its cell and the entries are numbered in the store's order. Ranked by distance, two lamps whose
// distances crossed swapped their cells and entries: both slots drawn anew, the table and the lights' buffer written, and what caches
// the atlas's light (the surface atlas, the bounce's probes) settled again while the camera moved.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { forgetLightPatternMaterial } from '../../../../sdk-core/src/world/material/lightPatternMaterial.ts'
import { createLightPatternPlanner, planLightPatterns, type AtlasShape } from './plan.ts'
import { lampsAlong } from './plan.fixture.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

/** Four cells of 8 texels. */
const AT: AtlasShape = { edge: 2, slot: 8, side: 16 }

/** The cell of each material of `plan`, by its name. */
const cellsOf = (plan: { slots: readonly { material: Material; cell: number }[] }) =>
  Object.fromEntries(
    plan.slots.map(({ material, cell }) => [(material as unknown as { name: string }).name, cell]),
  )

test('lamps whose distances cross under a limit keep their cells, entries, table and version; one replaced frees its cell to the next', () => {
  // Lamps a, b and c along the axis at 1, 2 and 10, each its own material; three entries, entry 0 among them: two lamps granted.
  const { store, materialOf, entries } = lampsAlong([1, 2, 10])
  const planner = createLightPatternPlanner()
  const plan = (x: number) => planLightPatterns(planner, store, AT, 3, [x, 0, 0], false, materialOf)
  const first = plan(0)
  assert.equal(first.skipped, 1, 'a limit leaves c out')
  assert.deepEqual(cellsOf(first), { a: 0, b: 1 })
  assert.deepEqual([...first.entryOf], [1, 2, 0])
  assert.deepEqual(entries, [1, 2, 0], 'the entries written into the store')
  const { table, version } = first
  // b comes nearer than a: neither leaves.
  const crossed = plan(1.6)
  assert.equal(crossed, first, 'the plan filled in place')
  assert.deepEqual(cellsOf(crossed), { a: 0, b: 1 }, 'each material keeps its cell')
  assert.deepEqual([...crossed.entryOf], [1, 2, 0], 'each lamp keeps its entry')
  assert.equal(crossed.table, table, 'the table stands')
  assert.equal(crossed.version, version)
  // At c, a is the farthest and leaves: c takes the cell a gave back, b keeps its own.
  const moved = plan(10)
  assert.deepEqual(cellsOf(moved), { c: 0, b: 1 })
  assert.deepEqual([...moved.entryOf], [0, 1, 2], 'numbered in the store’s order')
  assert.deepEqual(entries, [0, 1, 2])
  assert.notEqual(moved.table, table, 'the table moved')
  assert.ok(moved.version > version)
})

test('a plan of no limit is walked again only where the store or a setting moved', () => {
  const { store, materialOf } = lampsAlong([1, 2])
  const planner = createLightPatternPlanner()
  const plan = planLightPatterns(planner, store, AT, -1, [0, 0, 0], false, materialOf)
  assert.deepEqual([plan.skipped, [...plan.entryOf]], [0, [1, 2]])
  const { table, version } = plan
  planLightPatterns(planner, store, AT, -1, [5, 0, 0], false, materialOf)
  assert.deepEqual([plan.table, plan.version], [table, version], 'the eye moves nothing')
  planLightPatterns(planner, store, AT, -1, [0, 0, 0], true, materialOf)
  assert.notEqual(plan.table, table, 'the fog’s word is written in the table')
  assert.equal(plan.version, version, 'no entry nor slot moved')
})

test('a material disposed leaves the plan at the next image, though no light moved the store', () => {
  const { store, materialOf, materials, entries } = lampsAlong([1, 2])
  const planner = createLightPatternPlanner()
  const plan = () => planLightPatterns(planner, store, AT, -1, [0, 0, 0], false, materialOf)
  assert.deepEqual(cellsOf(plan()), { a: 0, b: 1 })
  const { epoch } = store
  forgetLightPatternMaterial(materials.get('b')!)
  assert.equal(store.epoch, epoch, 'the store did not move')
  assert.deepEqual(cellsOf(plan()), { a: 0 }, 'the disposed material holds no cell')
  assert.deepEqual(entries, [1, 0], 'its lamp wears none')
})

/** A plan whose walk throws at the second lamp's material, all of it then let go of: the first lamp's record watched. */
function planThrown() {
  const { store, materialOf } = lampsAlong([1, 2])
  const first = new WeakRef(store.light('lamp0')!)
  let asked = 0
  const throwing = (id: string) => {
    if (++asked > 1) throw new Error('no material')
    return materialOf(id)
  }
  const planner = createLightPatternPlanner()
  assert.throws(
    () => planLightPatterns(planner, store, AT, -1, [0, 0, 0], false, throwing),
    /no material/,
  )
  assert.equal(asked, 2, 'the walk met lamp0, then threw at lamp1')
  return first
}

test('a walk of the lamps that throws holds no lamp past the plan', async () => {
  const first = planThrown()
  assert.ok(await collectUntil(() => first.deref() === undefined), 'the lamp is collected')
})
