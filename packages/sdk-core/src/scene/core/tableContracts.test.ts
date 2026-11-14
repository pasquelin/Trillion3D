import test from 'node:test'
import assert from 'node:assert/strict'
import { assertSceneTables } from './tableContracts.ts'
import { assertCellNodes } from './tableCell.ts'
import { assertTablePartition, readCellPage, tablePartition } from './tablePartition.ts'
import {
  cells,
  CONTENT,
  CUBE,
  EMPTY,
  hasCode,
  HLOD,
  mesh,
  slot,
  tables,
} from './tableContracts.fixture.ts'

test('tables of an unknown version are refused rather than half-read', () => {
  assert.doesNotThrow(() => assertSceneTables(tables()))
  for (const field of ['version', 'nodeTableVersion', 'materialTableVersion'] as const)
    assert.throws(
      () => assertSceneTables({ ...tables(), [field]: 1 }),
      hasCode('UNSUPPORTED_SCENE_TABLES', `${field} 1`),
    )
  // A node table of version 3 says no node's visibility; it is refused, never read visible.
  assert.throws(
    () => assertSceneTables({ ...tables(), nodeTableVersion: 3 }),
    hasCode('UNSUPPORTED_SCENE_TABLES', 'nodeTableVersion 3'),
  )
  // Nor a node table of version 6, which says no animated node that streams and no bank's node.
  assert.throws(
    () => assertSceneTables({ ...tables(), nodeTableVersion: 6 }),
    hasCode('UNSUPPORTED_SCENE_TABLES', 'nodeTableVersion 6'),
  )
  // Nor a node table of version 5, whose lights `lights.json` alone now carries.
  assert.throws(
    () => assertSceneTables({ ...tables(), version: 7, nodeTableVersion: 5 }),
    hasCode('UNSUPPORTED_SCENE_TABLES', 'version 7'),
  )
  assert.equal(assertSceneTables({ ...tables(), version: 9 }).version, 9)
  assert.throws(
    () => assertSceneTables({ ...tables(), geometryTableVersion: 99 }),
    hasCode('UNSUPPORTED_SCENE_TABLES', 'geometryTableVersion 99'),
  )
  // The refusal says what to do — recompile the cache, and with which command.
  assert.throws(
    () => assertSceneTables({ ...tables(), materialTableVersion: 3 }),
    hasCode(
      'UNSUPPORTED_SCENE_TABLES',
      'recompile it with this one (pnpm run build:native, then trillion3d-compiler',
    ),
  )
  assert.throws(() => assertSceneTables(null), hasCode('INVALID_SCENE_TABLES'))
})

test('tables that lay out no document are refused by name', () => {
  const { document: _, ...without } = tables()
  assert.throws(
    () => assertSceneTables(without),
    (error: unknown) =>
      hasCode('INVALID_SCENE_TABLES')(error) &&
      (error as { details?: { missing?: string[] } }).details?.missing?.includes('document') ===
        true,
  )
})

test('a partition root of another version or shape is refused, and a cell is read only at its own', () => {
  const partition = {
    version: 13,
    pages: Array(8).fill(EMPTY),
    parents: Array(8).fill(''),
    meshes: [],
    cube: CUBE,
    content: CONTENT,
    scheme: 'hashSet' as const,
    flat: true,
    hlod: HLOD,
  }
  assert.deepEqual(assertSceneTables({ ...tables(), partition }).partition, partition)
  // Tables of this version name the box of what their cells hold; those of the version before name none.
  const { content: _content, ...unboxed } = partition
  assert.throws(
    () => assertSceneTables({ ...tables(), partition: unboxed }),
    hasCode('INVALID_SCENE_TABLES', 'the box of what their cells hold'),
  )
  assert.deepEqual(
    assertSceneTables({ ...tables(), version: 9, partition: unboxed }).partition,
    unboxed,
  )
  assert.throws(
    () => assertSceneTables({ ...tables(), partition: { ...partition, version: 4 } }),
    hasCode('UNSUPPORTED_SCENE_TABLES', 'partition version 4'),
  )
  // The rows and parents a root carries are fixed-width hexadecimal.
  for (const shape of [{ meshes: [7] }, { meshes: ['0'.repeat(16)] }, { parents: ['a'] }])
    assert.throws(
      () => assertSceneTables({ ...tables(), partition: { ...partition, ...shape } }),
      hasCode('INVALID_SCENE_TABLES'),
    )
  // A root is a fixed number of slots: fewer is not a root this runtime reads.
  assert.throws(
    () => assertSceneTables({ ...tables(), partition: { ...partition, pages: [EMPTY] } }),
    hasCode('INVALID_SCENE_TABLES'),
  )
  assert.deepEqual(assertCellNodes({ version: 4, nodes: [] }), [])
  // A cell of version 2 names no animated object's track nor its source row, one of version 3 no
  // source node.
  for (const version of [1, 2, 3])
    assert.throws(() => assertCellNodes({ version, nodes: [] }), hasCode('INVALID_SCENE_TABLES'))
  // Every row names the source node it draws, fixed-width.
  const row = { sourceNode: '0000000a', parent: null, mesh: 0 }
  assert.deepEqual(assertCellNodes({ version: 4, nodes: [row] }), [row])
  for (const sourceNode of [undefined, 10, '', 'a', '0000000A', '0000000g'])
    assert.throws(
      () => assertCellNodes({ version: 4, nodes: [row, { ...row, sourceNode }] }, 'a cell'),
      hasCode('INVALID_SCENE_TABLES', 'a cell names a node whose sourceNode'),
    )
})
test('the root gives its slots, box, rows and parents; a page is read alone, checked', () => {
  // The root names an index page `a` and a region page `b`; `a` names the region pages `c`, `d`.
  const [m, n] = [slot('e', [0, 0, 0, 0, 0, 0]), slot('f', [0, 0, 0, 0, 0, 0])]
  const [a, b] = [slot('a', [0, 0, 0, 2, 1, 1]), slot('b', [-3, 0, 0, -2, 5, 1])]
  const meshes = [mesh(0, 2, () => 2), mesh(3, 17, (rung) => Math.min(17, rung + 1))]
  const root = {
    version: 13,
    pages: [a, b, ...Array(6).fill(EMPTY)],
    parents: ['0000000a', '0000000a00000002', ...Array(6).fill('')],
    meshes,
    cube: CUBE,
    scheme: 'hashSet' as const,
    flat: true,
    hlod: HLOD,
  }
  const partition = tablePartition(root)
  assert.deepEqual(partition.bounds, [-3, 0, 0, 2, 5, 1])
  const content = slot('c', [-4, 0, -1, 2, 6, 1]).slice(72)
  assert.deepEqual(tablePartition({ ...root, content }).bounds, [-4, 0, -1, 2, 6, 1])
  assert.throws(() => assertTablePartition({ ...root, content: 'ff' }), /misses its root/)
  assert.deepEqual(
    [partition.meshes, [...partition.totals]],
    [
      [0, 3],
      [
        [0, 2],
        [3, 17],
      ],
    ],
  )
  assert.deepEqual(partition.parents, [2, 10])
  assert.deepEqual(
    partition.pages.map(({ parents }) => parents),
    [[10], [10, 2]],
  )
  assert.deepEqual([partition.cube, partition.rows.get(3)!.slice(0, 3)], [16, [1, 2, 3]])
  assert.deepEqual(
    partition.pages.map(({ page }) => page.url),
    ['a', 'b'].map((digest) => `scene-page-${digest.padStart(64, '0')}.json`),
  )
  const read = (body: unknown) => readCellPage(new TextEncoder().encode(JSON.stringify(body)), 'p')
  const index = read({
    version: 13,
    pages: [slot('c', [0, 0, 0, 1, 1, 1]), EMPTY],
    parents: ['', ''],
  })
  assert.deepEqual(
    [index.pages!.map(({ bounds }) => bounds), index.cells],
    [[[0, 0, 0, 1, 1, 1]], null],
  )
  // An index page lists beside each page the parents its cells hang under.
  assert.throws(
    () => read({ version: 13, pages: [EMPTY] }),
    hasCode('INVALID_SCENE_TABLES', 'parents'),
  )
  const region = read({ version: 13, first: 7, cells: cells(0, 1), meshPages: [m, n] })
  assert.deepEqual(
    region.cells!.map(({ url, meshPages }) => [url, meshPages]),
    [
      ['0', [m, n]],
      ['1', [m, n]],
    ],
  )
  // A page of another version, of neither pages nor cells, or naming a mesh page that is no slot,
  // is refused.
  assert.throws(
    () => read({ version: 4, cells: [] }),
    hasCode('UNSUPPORTED_SCENE_TABLES', 'version 4'),
  )
  assert.throws(() => read({ version: 13 }), hasCode('INVALID_SCENE_TABLES'))
  const badSlot = { version: 13, first: 0, cells: cells(3), meshPages: ['e'] }
  // A region page names the cook's rank of its first cell, which the world roots number it by.
  assert.equal(region.first, 7)
  assert.throws(
    () => read({ version: 13, cells: cells(0), meshPages: [m] }),
    hasCode('INVALID_SCENE_TABLES', 'first cell'),
  )
  assert.throws(() => read(badSlot), hasCode('INVALID_SCENE_TABLES', 'mesh pages'))
  assert.throws(
    () => read({ version: 13, pages: ['z'.repeat(168)], parents: [''] }),
    hasCode('INVALID_SCENE_TABLES'),
  )
})

test('a root counts its main grids and says which grid lies flat unlike the first, a cell names its main grid', () => {
  const root = {
    ...{ version: 13, pages: Array(8).fill(EMPTY), parents: Array(8).fill('') },
    ...{ meshes: [], cube: CUBE, content: CONTENT, scheme: 'hashSet' as const, flat: true },
  }
  const grids = (hlod: object, flat = true) =>
    tablePartition({ ...root, flat, hlod: { ...HLOD, ...hlod } }).hlod.grids
  // A root counting none has the one main grid, the first, and every grid lies flat as it does.
  assert.deepEqual(
    grids({}).map(({ main }) => main),
    [true, false, false],
  )
  assert.deepEqual(
    grids({ mains: 2 }).map(({ main }) => main),
    [true, true, false],
  )
  // The flags of the second grid say it lies flat unlike the root's `flat` (4); the root's says
  // the first's.
  const unlike = HLOD.grids.map(
    (grid, at) => grid.slice(0, 48) + (at === 1 ? '00000004' : '00000000'),
  )
  const flats = (flat: boolean) => grids({ grids: unlike, mains: 2 }, flat).map((grid) => grid.flat)
  assert.deepEqual(
    [flats(true), flats(false)],
    [
      [true, false, true],
      [false, true, false],
    ],
  )
  // A count that is no whole number of the grids listed is no root this runtime reads.
  for (const shape of [{ mains: 0 }, { mains: 4 }, { mains: 1.5 }])
    assert.throws(
      () => assertSceneTables({ ...tables(), partition: { ...root, hlod: { ...HLOD, ...shape } } }),
      hasCode('INVALID_SCENE_TABLES'),
      JSON.stringify(shape),
    )
  // Several main grids are pages of the next version: 14 beside 13, 16 beside 15, which names the
  // grids, 18 beside 17, whose objects that move take their HLOD layer, laid out as 15; this
  // runtime reads those six and no other.
  const names = ['MainPartition', 'MainPartition:near', 'HLOD1_256m_512m']
  const grid1 = { ...root, hlod: { ...HLOD, mains: 2 } }
  for (const version of [14, 15, 16, 17, 18]) {
    const hlod = version < 15 ? grid1.hlod : { ...grid1.hlod, names }
    const partition = { ...grid1, hlod, version }
    assert.equal(assertSceneTables({ ...tables(), partition }).partition?.version, version)
  }
  assert.throws(
    () => assertSceneTables({ ...tables(), partition: { ...grid1, version: 19 } }),
    hasCode('UNSUPPORTED_SCENE_TABLES', 'version 19'),
  )
  // Each grid's name, from 15 on: one a grid, a text, never left out; a root before names none.
  assert.deepEqual(
    grids({ names }).map(({ name }) => name),
    names,
  )
  assert.deepEqual(
    grids({}).map(({ name }) => name),
    [undefined, undefined, undefined],
  )
  const shapes = [
    [15, {}],
    [15, { names: ['a'] }],
    [15, { names: [1, 2, 3] }],
    [15, { names: 'abc' }],
    [13, { names }],
  ] as const
  for (const [version, shape] of shapes)
    assert.throws(
      () =>
        assertSceneTables({
          ...tables(),
          partition: { ...root, version, hlod: { ...HLOD, ...shape } },
        }),
      hasCode('INVALID_SCENE_TABLES'),
      `${version} ${JSON.stringify(shape)}`,
    )
  const [m, n] = [slot('e', [0, 0, 0, 0, 0, 0]), slot('f', [0, 0, 0, 0, 0, 0])]
  const read = (main: unknown) =>
    readCellPage(
      new TextEncoder().encode(
        JSON.stringify({
          version: 13,
          first: 0,
          cells: [{ ...cells(0)[0], main }],
          meshPages: [m, n],
        }),
      ),
      'p',
    ).cells![0].main
  assert.equal(read(1), 1)
  assert.equal(read(undefined), 0, 'a cell of the first main grid names none')
  assert.throws(() => read(1.5), hasCode('INVALID_SCENE_TABLES'))
  assert.throws(() => read(-1), hasCode('INVALID_SCENE_TABLES'))
})
