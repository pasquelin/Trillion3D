// Twins in one session (`keptFields.ts`, #1605): the meshes of one session made of the same triangles — the same box placed as two
// primitives — build one field, the others waiting for it: same line, same pace, nothing of another session holds them. A twin the first
// image's view reaches puts the build first, and holds that image as its own would. A session let go before the field it took lands ends
// with nothing told.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { VoxelKernel } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import { nothing } from '../../../../../sdk-core/src/runtime/nothing.ts'
import type { TrackedRoot } from '../objectTable.ts'
import { createFieldCache, fieldKeyOf } from './fieldCache.ts'
import { digested, heldKernel, measures, runtimeOf, session } from './fieldCache.fixture.ts'
import { createRuntimeFields } from './runtimeFields.ts'
import { root, settle, tasksIn } from './runtimeFields.fixture.ts'
import { fieldsHoldFirstImage } from './sessionFields.ts'

// Mutants, each red: a twin built on its own (`if (first) return void (first.twins ??= []).push(build)` dropped: four measures); the
// line's reach blind to the twins (`reached` reading the build's own root alone: the mesh behind planned first).
test('twins of one session build one field, a twin in the first image’s reach putting it first and holding that image', async () => {
  const held = heldKernel()
  const [other, behind, first, twin] = await Promise.all([1.5, 2, 1, 1].map(digested))
  const twinRoot = root(twin)
  const order = { loading: () => true, reaches: (placed: TrackedRoot) => placed === twinRoot }
  const one = session(createFieldCache(), held.kernel, order)
  const firstRoot = root(first)
  for (const placed of [root(other), root(behind), firstRoot, twinRoot]) one.fields.fieldOf(placed)
  await settle()
  assert.deepEqual(one.planned, [1.5, 1], 'the twins’ build planned next: the view reaches one')
  const rt = runtimeOf(one.fields, [twinRoot])
  assert.equal(fieldsHoldFirstImage(rt), true, 'the twin in reach holds the first image')
  for (let image = 0; image < 3; image++) {
    held.lands.shift()?.()
    await settle()
  }
  assert.equal(one.fields.building, false)
  assert.equal(fieldsHoldFirstImage(rt), false)
  assert.equal(measures(one.asked), 3, 'three meshes measured, the twins once')
  const [a, b] = [firstRoot, twinRoot].map((placed) => one.fields.fieldOf(placed)!)
  assert.ok(a && b && a.mesh !== b.mesh, 'one field each, numbered apart')
  assert.deepEqual(
    one.records.filter((record) => record.cached).map((record) => record.mesh),
    [b.mesh],
    'the twin’s record says none of it ran',
  )
  one.fields.dispose()
})

// A build that fails ends its twins with none: they are the same triangles, which would fail the same.
test('the twins of a build that fails end with it, none built nor waited for', async () => {
  const refusing: VoxelKernel = () => Promise.reject(new Error('device lost'))
  const said: unknown[] = []
  const fields = createRuntimeFields(
    () => refusing,
    tasksIn(),
    (error) => said.push(error),
    nothing,
    undefined,
    undefined,
    createFieldCache(),
  )
  const [first, twin] = await Promise.all([1, 1].map(digested))
  const placed = [root(first), root(twin)]
  for (const one of placed) fields.fieldOf(one)
  await settle()
  assert.equal(fields.building, false)
  assert.deepEqual(
    placed.map((one) => [fields.awaits(one), fields.fieldOf(one)]),
    [
      [false, undefined],
      [false, undefined],
    ],
  )
  assert.equal(said.length, 1, 'said once')
  fields.dispose()
})

// Mutant, red: the twins ended after the build's end where a session let go returns first (the loop of `close` out of its `finally`): the
// twins of a build of a session let go stay under way, the session building for good.
test('a session let go ends its builds and their twins', async () => {
  const one = session(createFieldCache())
  const [first, twin] = await Promise.all([1, 1].map(digested))
  const placed = [root(first), root(twin)]
  for (const each of placed) one.fields.fieldOf(each)
  one.fields.dispose()
  await settle()
  assert.equal(one.fields.building, false)
  assert.deepEqual(
    placed.map((each) => one.fields.awaits(each)),
    [false, false],
  )
})

// Mutant, red: a field taken landed whatever became of the session (`close` without its `fields.abort.signal.aborted` return): the
// version moves, the field is told built and its record told, in a session let go.
test('a session let go between the ask of a kept field and its landing ends its build with nothing told nor kept', async () => {
  const cache = createFieldCache()
  const editor = session(cache)
  const tree = await digested(1)
  editor.fields.fieldOf(root(tree))
  await settle()
  const kept = cache.take(fieldKeyOf(tree, false)!)
  const game = session(cache)
  const placed = root(await digested(1))
  game.fields.fieldOf(placed)
  assert.equal(game.fields.building, true)
  game.fields.dispose()
  await game.fields.settled(() => new Promise(() => {}))
  assert.equal(game.fields.building, false, 'its build ended')
  assert.equal(game.fields.awaits(placed), false)
  assert.equal(game.fields.version, 0, 'nothing placed')
  assert.equal(game.built(), 0, 'nothing told built')
  assert.deepEqual(game.records, [], 'no record')
  assert.equal(game.fields.fieldOf(placed), undefined)
  assert.equal(cache.take(fieldKeyOf(tree, false)!), kept, 'the page’s field as it was')
  editor.fields.dispose()
})
