// The page's fields built at run time (`fieldCache.ts`, #1605): a second world on the same page and device — a game started from its
// editor —, a scene opened again, a session made again after its device was lost built every field again from scratch, 8.8 s to the
// game's first image where 1.5 s without the fields. A field is CPU data that depends on its tree's triangles and its two-sidedness
// alone: kept by them, page-wide, within a bound of bytes, the least recently used leaving first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { nothing } from '../../../../../sdk-core/src/runtime/nothing.ts'
import { WORLD_FIELD_RULES } from '../../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { MeshField } from '../../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { VoxelKernel } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import type { RayTracingTree } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { sha256Hex } from '../../../geometry/streaming/sha256Hex.ts'
import type { TrackedRoot } from '../objectTable.ts'
import type { FieldBuildRecord } from './buildClock.ts'
import { createFieldCache, fieldKeyOf, pageFieldCache, type FieldCache } from './fieldCache.ts'
import type { RuntimeFieldTasks } from './fieldLine.ts'
import { createRuntimeFields } from './runtimeFields.ts'
import { dropping, root, settle, tasksIn, treeOf } from './runtimeFields.fixture.ts'
import { fieldsHoldFirstImage } from './sessionFields.ts'

/** The tree of the tetrahedron of `size` metres made anew, with its triangles' digest, as a world's cut makes it
 *  (`geometry/work/task.ts`). */
const digested = async (size: number): Promise<RayTracingTree> => {
  const tree = treeOf(size)
  return { ...tree, digest: await sha256Hex(tree.triangles as Uint32Array<ArrayBuffer>) }
}

/** A session's fields reading `cache`, its builds counted (`asked`: plans, measures and assemblies) and their records kept. */
function session(cache: FieldCache) {
  const asked: string[] = []
  const records: FieldBuildRecord[] = []
  let built = 0
  const tasks = tasksIn()
  const counted: RuntimeFieldTasks = {
    plan: (...args) => (asked.push('plan'), tasks.plan(...args)),
    finish: (...args) => (asked.push('finish'), tasks.finish(...args)),
  }
  const kernel: VoxelKernel = (job, land) => (asked.push('measure'), dropping(job, land))
  const fields = createRuntimeFields(
    () => kernel,
    counted,
    assert.ifError,
    () => void built++,
    (record) => records.push(record),
    undefined,
    cache,
  )
  return { fields, asked, records, built: () => built }
}

/** The session `fields` holds, its first image at the camera, about the placements `roots`. */
const runtimeOf = (fields: ReturnType<typeof session>['fields'], roots: TrackedRoot[]) =>
  ({
    runtimeFields: { fields },
    layout: { selectionRoots: roots },
    distanceFields: { settings: resolveSettings(WORLD_FIELD_RULES, {}) },
    run: { initialLoad: true, gate: { cam: { eye: new Float64Array(3) } } },
  }) as unknown as WebgpuPagesRuntime

/** `field` without its number: the bytes a build gives. */
const bytesOf = ({ mesh: _, ...rest }: MeshField) => rest

// Mutant, red: the page's field never looked up as a build is asked (`fields.cache.take` dropped from `ask`) — the second session plans,
// measures and assembles again, and its first image waits for it.
test('a second session asking the same triangles builds nothing, and its first image does not wait for the field', async () => {
  const cache = createFieldCache()
  const editor = session(cache)
  const first = await digested(1)
  editor.fields.fieldOf(root(first))
  await settle()
  const built = editor.fields.fieldOf(root(first))!
  assert.deepEqual(editor.asked, ['plan', 'measure', 'finish'], 'the first session builds it')
  editor.fields.dispose()
  const game = session(cache)
  const placed = root(await digested(1))
  const rt = runtimeOf(game.fields, [placed])
  assert.equal(game.fields.fieldOf(placed), undefined, 'none in the turn it is asked, as a build')
  assert.equal(fieldsHoldFirstImage(rt), true)
  await Promise.resolve()
  assert.equal(fieldsHoldFirstImage(rt), false, 'a turn later, no build to wait for')
  assert.equal(game.fields.awaits(placed), false)
  assert.equal(game.fields.building, false)
  assert.equal(game.fields.version, 1, 'it ended as a build ends: the scene places it')
  assert.equal(game.built(), 1, 'told as a field built: a resource landed')
  assert.deepEqual(game.asked, [], 'no plan, no measure, no assembly')
  assert.deepEqual(bytesOf(game.fields.fieldOf(placed)!), bytesOf(built), 'the same field')
  assert.equal(game.records.length, 1)
  assert.equal(game.records[0].cached, true, 'its record says nothing ran')
  assert.equal(editor.records[0].cached, false)
  game.fields.dispose()
})

// Mutants, each red: the key without the two-sidedness (`fieldKeyOf` answering the digest alone); a tree with no digest keyed (`digest &&`
// dropped: every such tree one key).
test('other triangles, the other two-sidedness, or a tree with no digest build their own field', async () => {
  const cache = createFieldCache()
  const one = session(cache)
  const tree = await digested(1)
  one.fields.fieldOf(root(tree))
  one.fields.fieldOf(root(treeOf(0.75)))
  await settle()
  const two = session(cache)
  for (const placed of [
    root(await digested(1.5)),
    { ...root(await digested(1)), doubleSided: true },
    root(treeOf(0.75)),
  ])
    two.fields.fieldOf(placed)
  await settle()
  assert.deepEqual(
    two.records.map((record) => record.cached),
    [false, false, false],
  )
  assert.equal(two.asked.filter((step) => step === 'measure').length, 3, 'three builds')
  const again = session(cache)
  again.fields.fieldOf({ ...root(await digested(1)), doubleSided: true })
  await settle()
  assert.deepEqual(again.asked, [], 'the two-sided one built before, kept apart')
  for (const each of [one, two, again]) each.fields.dispose()
})

// Mutant, red: the page's field handed as kept (`{ ...kept, mesh: numberOf(fields, build) }` as `kept`) — two trees of the same triangles
// share one number in the new session, the number of the session that built it.
test('a field the page kept takes the number of the session that asks it, the kept one untouched', async () => {
  const cache = createFieldCache()
  const editor = session(cache)
  const placed = root(await digested(1))
  editor.fields.fieldOf(placed)
  await settle()
  const built = editor.fields.fieldOf(placed)!
  assert.equal(built.mesh, -1)
  const game = session(cache)
  game.fields.fieldOf(root(await digested(0.5)))
  await settle()
  const [a, b] = [root(await digested(1)), root(await digested(1))]
  game.fields.fieldOf(a)
  game.fields.fieldOf(b)
  await settle()
  const numbers = [a, b].map((one) => game.fields.fieldOf(one)!.mesh)
  assert.deepEqual(numbers, [-2, -3], 'its own numbers, after the one its build took')
  assert.deepEqual(
    game.records.map((record) => [record.mesh, record.cached]),
    [
      [-1, false],
      [-2, true],
      [-3, true],
    ],
    'its records name them',
  )
  assert.equal(built.mesh, -1, 'the kept field keeps the number of the session that built it')
  game.fields.dispose()
})

/** A field of one mip holding `bytes` bytes of bricks. */
const fieldOf = (bytes: number) =>
  ({
    mesh: -1,
    mips: [{ indirection: new Uint32Array(0), bricks: new Uint8Array(bytes) }],
  }) as unknown as MeshField

// Mutants, each red: the bound by count (`entries.evict(() => entries.size > 2)`); the touch of a field taken left out (`take` as
// `entries.entry(key)?.value`: the first kept leaves first, read or not).
test('the kept fields stay within their bytes, the least recently used leaving first', () => {
  const cache = createFieldCache(3000)
  const [a, b, c] = [1000, 1000, 1500].map(fieldOf)
  cache.keep('a', a)
  cache.keep('b', b)
  assert.equal(cache.take('a'), a, 'read last')
  cache.keep('c', c)
  assert.deepEqual(
    ['a', 'b', 'c'].map((key) => cache.take(key)),
    [a, undefined, c],
    'b, the least recently used, left',
  )
  cache.keep('d', fieldOf(400))
  assert.equal(cache.take('a'), a, 'within the bound, nothing leaves')
  cache.keep('e', fieldOf(4000))
  assert.equal(cache.take('e'), undefined, 'one larger than the bound is not kept')
})

/** Whether `value` is plain CPU data: numbers, texts, flags, lists, typed arrays and records of them — nothing of a device or a
 *  session (a buffer, a function, a promise). */
function plain(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return typeof value !== 'function'
  if (ArrayBuffer.isView(value)) return true
  const kind = Object.getPrototypeOf(value)
  if (kind !== Object.prototype && kind !== Array.prototype) return false
  return Object.values(value).every(plain)
}

// A device lost tears its session down (`rt.signal`'s abort disposes the fields) and a new session is made on the new device: what the
// page kept holds no GPU resource nor anything of the session, and serves the new one. Mutant, red: the cache made by each session's
// fields (`cache: FieldCache = pageFieldCache` as `= createFieldCache()`: the second session finds none) — read here through the page's
// own default, as the sessions use it.
test('a session torn down leaves the page’s fields usable, plain CPU data holding nothing of a device', async () => {
  const lost = createRuntimeFields(() => dropping, tasksIn(), assert.ifError, nothing)
  const tree = await digested(0.25)
  lost.fieldOf(root(tree))
  await settle()
  const built = lost.fieldOf(root(tree))!
  lost.dispose()
  const remade = createRuntimeFields(
    () => () => assert.fail('no measure: the page kept the field'),
    { plan: () => assert.fail('no plan'), finish: () => assert.fail('no assembly') },
    assert.ifError,
    nothing,
    (record) => assert.ok(record.cached),
  )
  const placed = root(await digested(0.25))
  remade.fieldOf(placed)
  await settle()
  const field = remade.fieldOf(placed)!
  assert.deepEqual(bytesOf(field), bytesOf(built), 'the field the lost session built')
  const kept = pageFieldCache.take(fieldKeyOf(tree, false)!)
  assert.equal(kept, built, 'the page keeps the field the lost session built')
  assert.ok(plain(kept) && plain(field), 'plain CPU data')
  remade.dispose()
})
