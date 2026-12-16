// A partitioned model's one cell, read at its first copies alone (`modelCellRead.ts`): its load
// keeps what the partition's root says of it and asks nothing more; the first `object.instances`
// reads its one index page and its cell file, once a record, by the copies' family; copies placed
// before it arrived take its rows once it has, in place under a running session. A model whose
// objects lie in several cells streams by cells: refused by name, at once where its root says so,
// else once its page is read. Oracle: hand-made pages and the repository's compiled test scenes.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import type { TablePartition } from '../../../../../sdk-core/src/scene/core/tablePartition.ts'
import { createPageCache } from '../../../geometry/streaming/pageCache.ts'
import { compiledManifest, compiledModel, servedFromDisk } from './compiledModel.fixture.ts'
import { joinWorld } from './modelJoin.fixture.ts'
import { cellOfPartition, loadModel } from './modelLoad.ts'
import { answerModelInstances, type ModelInstances } from './modelInstances.ts'
import { copiedCell } from './modelInstanceCell.ts'
import { copiesRefused, readCell } from './modelCellRead.ts'
import { readModelCell } from './modelCell.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

// As a world's loader says it (`../loader.ts`).
answerModelInstances()

const BASE = 'https://cache.test/key/'
const encode = (body: unknown) => new TextEncoder().encode(JSON.stringify(body))
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** A partition whose root names `pages` index pages and `hlod` HLOD 0 cells. */
const partition = (pages: number, hlod = 0) =>
  ({
    hlod: { cells: hlod },
    pages: Array.from({ length: pages }, (_, k) => ({
      page: { url: `scene-page-${k}.json`, bytes: 1, sha256: 'ab'.repeat(32) },
    })),
  }) as unknown as TablePartition

test('a load reads nothing of the cell: the root says its one page, or why it streams', () => {
  assert.equal(cellOfPartition(null, BASE), undefined, 'no partition')
  assert.deepEqual(cellOfPartition(partition(1, 3), BASE), {
    streams: 'HLOD actors stand for its cells',
  })
  assert.deepEqual(cellOfPartition(partition(2), BASE), {
    streams: 'its cell index spans several pages',
  })
  assert.deepEqual(cellOfPartition(partition(1), BASE), {
    page: { url: `${BASE}scene-page-0.json`, bytes: 1, sha256: 'ab'.repeat(32) },
  })
})

/** `files` served by name beside `BASE`, the names asked recorded. */
function served(t: TestContext, files: Record<string, Uint8Array>) {
  const asked: string[] = []
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const name = String(input).slice(BASE.length)
    asked.push(name)
    return new Response(files[name]?.slice(), { headers: { 'content-type': 'application/json' } })
  })
  return asked
}
/** The slot of `bytes` at `url`, as a page or a root names it. */
const slot = (url: string, bytes: Uint8Array) => ({ url, bytes: bytes.length, sha256: sha(bytes) })
/** A cell record of a region page: its file, its HLOD 0 cell if any. */
const record = (url: string, bytes: Uint8Array, hlod: unknown = null) => ({
  ...{ url, sha256: sha(bytes), bytes: bytes.length, parents: [], meshes: [[0, 1]] },
  ...{ bounds: [0, 0, 0, 1, 1, 1], grid: [0, 0, 0], hlod },
})
const cellFile = encode({
  version: 4,
  nodes: [{ mesh: 0, parent: null, sourceNode: '00000002', translation: [0, 3, 0] }],
})
const page = (cells: unknown[]) => encode({ version: 13, first: 0, meshPages: [], cells })

test('the first copies read the one page and the one cell it lists, each proven by its slot', async (t) => {
  const index = page([record('scene-cell-0.json', cellFile)])
  const asked = served(t, { 'scene-page-0.json': index, 'scene-cell-0.json': cellFile })
  const cell = await readModelCell(slot(`${BASE}scene-page-0.json`, index))
  assert.ok('rows' in cell && cell.url === `${BASE}scene-cell-0.json`)
  assert.deepEqual([cell.rows.nodes, [...cell.rows.ranks], cell.rows.locals[13]], [1, [-1, 0], 3])
  assert.deepEqual(asked, ['scene-page-0.json', 'scene-cell-0.json'])
  const wrong = { ...slot(`${BASE}scene-page-0.json`, index), sha256: 'cd'.repeat(32) }
  await assert.rejects(readModelCell(wrong), {
    code: 'INVALID_CACHE',
    message: /^Corrupt cache object/,
  })
})

test('a page listing several cells, inner pages or an HLOD actor tells why the model streams', async (t) => {
  const two = page([record('scene-cell-0.json', cellFile), record('scene-cell-1.json', cellFile)])
  const stood = page([record('scene-cell-0.json', cellFile, [0, [0, 0, 0, 1, 1, 1], 1, 0])])
  const inner = encode({ version: 13, pages: ['0'.repeat(168)], parents: [''] })
  const asked = served(t, { two: two, stood, inner })
  const why = async (name: string, bytes: Uint8Array) => {
    const cell = await readModelCell(slot(`${BASE}${name}`, bytes))
    return 'streams' in cell ? cell.streams : 'copied'
  }
  assert.equal(await why('two', two), 'its objects lie in 2 cells')
  assert.equal(await why('stood', stood), 'an HLOD actor stands for its cell')
  assert.equal(await why('inner', inner), 'its cell index spans several pages')
  assert.deepEqual(asked, ['two', 'stood', 'inner'], 'no cell file read for any')
})

/** The addresses of a model's index pages and cell files among `asked`. */
const cellReads = (asked: readonly string[]) =>
  asked.filter((url) => /\/scene-(page|cell)-/.test(url))

test('a model never copied reads no cell; its first copies read two files, once a record', async (t) => {
  const asked = servedFromDisk(t)
  const terrain = await loadModel(compiledManifest('mountain-terrain'), {
    pageCache: createPageCache(),
  })
  assert.deepEqual(cellReads(asked), [], 'a plain load: no page, no cell')
  // Two copies made at once, before the read lands: one read for both; each in a world told its
  // content changed once it has, so its world places the cell's rows.
  const told: object[] = []
  for (const capacity of [2, 3]) {
    const copies = object.instances(terrain, { capacity })
    const link = { content: (node: object) => told.push(node) }
    copies._link = link as unknown as typeof copies._link
  }
  await readCell(terrain.record)
  const read = cellReads(asked)
  assert.equal(read.length, 2, read.join())
  assert.ok(/scene-page-/.test(read[0]!) && /scene-cell-0\.json$/.test(read[1]!))
  assert.equal(told.length, 2, 'each copies’ world told')
  // Copies made since find their cell read: they ask nothing more, of the network or of their world.
  const since = object.instances(terrain, { capacity: 4 })
  since._link = { content: (node: object) => told.push(node) } as unknown as typeof since._link
  await turns(1)
  assert.equal(cellReads(asked).length, 2, 'copies made since read nothing more')
  assert.equal(told.length, 2, 'nor tell their world: no restyle, no resolution for nothing')
})

// A cell that did not read is asked again by the next copies: a network error refuses
// by name the copies that waited on it, never every later copy of the model until a reload (#1286).
test('a cell that did not read is read again by the next copies', async (t) => {
  const asked = servedFromDisk(t)
  const terrain = await loadModel(compiledManifest('mountain-terrain'), {
    pageCache: createPageCache(),
  })
  const disk = globalThis.fetch
  t.mock.method(Math, 'random', () => 0) // no wait between the loader's quick tries
  let down = true
  // A server error at every quick try: the network down would be waited for, never a failure.
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    if (down && /scene-page-/.test(String(input))) return new Response('', { status: 503 })
    return disk(input)
  })
  object.instances(terrain, { capacity: 2 })
  await readCell(terrain.record)
  const why = copiesRefused(terrain.record) ?? ''
  assert.ok(why.startsWith("source's one cell did not read"), why)
  down = false
  object.instances(terrain, { capacity: 2 })
  await readCell(terrain.record)
  assert.equal(copiesRefused(terrain.record), undefined, 'read again: its copies drawn')
  assert.equal(cellReads(asked).length, 2, 'its page and its cell, once each')
})

test('copies joined before their cell arrived take its rows once it has, grown in place', async (t) => {
  servedFromDisk(t)
  for (const grows of [false, true]) {
    // A model read anew each time: its cell still to read when its copies join.
    const terrain = await loadModel(compiledManifest('mountain-terrain'), {
      pageCache: createPageCache(),
    })
    const { joins, session, calls, said, members, add } = joinWorld()
    session.growsInPlace = () => grows
    joins.opened([])
    add(terrain)
    joins.reconcile(members, session)
    await joins.flying
    const copies = object.instances(terrain, { capacity: 100 }) as ModelInstances
    add(copies)
    joins.reconcile(members, session)
    await joins.flying
    calls.length = 0
    // Compared, never inspected: a model's graph printed whole is no failure message.
    assert.ok(copiedCell(copies) === undefined, 'joined, its cell still on its way')
    assert.ok(!calls.some((call) => call.startsWith('grow')), 'nothing grown for it yet')
    await readCell(terrain.record)
    joins.reconcile(members, session)
    const grown = calls.filter((call) => call.startsWith('grow'))
    if (!grows) {
      const refusal = `the session grows no row for the copies of ${terrain.record.manifestUrl}`
      assert.deepEqual(said.at(-1)?.[1], refusal)
    } else {
      assert.equal(grown.length, 5, 'each primitive’s rows grown once, in place')
      const { nodes, rows } = copiedCell(copies)!
      assert.equal(nodes[0]!.mesh.links[0]!.placements!.live[rows[99]!], 1, 'the last copy drawn')
    }
    copies.destroy()
  }
})

test('a model whose objects lie in several cells streams by cells: its copies are refused', async (t) => {
  const garden = await compiledModel(t, 'kinetic-garden')
  // Its root names one page: the first copies are made, and refused once it is read.
  const { joins, session, said, members, add } = joinWorld()
  joins.opened([])
  add(object.instances(garden, { capacity: 2 }) as ModelInstances)
  joins.reconcile(members, session)
  await joins.flying
  await readCell(garden.record)
  joins.reconcile(members, session)
  const streams =
    'source streams by cells (its objects lie in 4 cells): compile it with `partitionGrid: false`'
  assert.ok(
    said.some(([, why]) => why!.startsWith(streams)),
    JSON.stringify(said),
  )
  assert.throws(() => object.instances(garden, { capacity: 2 }), {
    code: 'INVALID_INSTANCES',
    message: `A model's instances' ${streams} to draw copies of it, or place it again with scene.load`,
  })
})
