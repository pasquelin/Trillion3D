import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { PreparedSceneTables } from '../../../packages/sdk-core/src/scene/core/tableContracts.ts'
import { cellWorld } from '../../../packages/sdk-browser/src/geometry/hlod/cellWorld.fixture.ts'
import {
  encodeWorldRoots,
  encodeWorldRootsDag,
} from '../../../packages/sdk-core/src/manifest/worldRootsRecords.fixture.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { graphOf, graphWeight } from './graphWeight.ts'

test('a world graph weighs its files, its heaviest cell alone, and what its actors wear apart', () => {
  const { spec, ...dag } = cellWorld()
  const [table, records] = [encodeWorldRoots(spec), encodeWorldRootsDag(dag)]
  const tables = {
    materials: [{ name: 'unworn' }, { map: { texture: 1 } }, { name: 'plain' }],
    textures: [{ url: 'unworn.png' }, { url: 'worn.png' }],
    hlodMaterials: [1, 2, 1],
  }
  const weight = graphWeight(table, records, tables as unknown as PreparedSceneTables)
  assert.equal(weight['graph cells'], 4)
  assert.equal(weight['graph clusters'], dag.clusters.length)
  assert.equal(weight['graph file bytes'], table.byteLength + records.byteLength)
  const inCell = [0, 1].map((cell) => dag.clusters.filter((c) => c.hlod === cell).length)
  assert.equal(weight['most clusters in a cell'], maxOf(inCell))
  const heaviest = weight['heaviest cell record bytes']
  assert.ok(heaviest > 188 * maxOf(inCell) && heaviest < records.byteLength)
  const worn = [[1, 2, 1], { map: { texture: 1 } }, { name: 'plain' }, { url: 'worn.png' }]
  assert.equal(
    weight['actor table bytes'],
    worn.reduce((sum: number, value) => sum + JSON.stringify(value).length, 0),
  )
})

test('a cooked scene is weighed in the folder its manifest points at; no manifest, no graph, no weight', () => {
  const root = mkdtempSync(join(tmpdir(), 'graph-weight-')),
    manifest = join(root, 'manifest.json')
  try {
    assert.deepEqual([graphOf(null), graphOf(manifest)], [{}, {}])
    mkdirSync(join(root, 'key'))
    writeFileSync(manifest, JSON.stringify({ url: 'key/clusters.json' }))
    assert.deepEqual(graphOf(manifest), {}, 'a scene compiled without HLOD')
    const { spec, ...dag } = cellWorld()
    const tables = { materials: [], textures: [], hlodMaterials: [] }
    writeFileSync(join(root, 'key', 'world-roots.table'), encodeWorldRoots(spec))
    writeFileSync(join(root, 'key', 'world-roots.dag'), encodeWorldRootsDag(dag))
    writeFileSync(join(root, 'key', 'scene-tables.json'), JSON.stringify(tables))
    assert.equal(graphOf(manifest)['graph clusters'], dag.clusters.length)
  } finally {
    rmSync(root, { recursive: true })
  }
})

test('a scene cooked one head a cell weighs its table, its index and its records, not its pages', () => {
  const root = mkdtempSync(join(tmpdir(), 'graph-weight-')),
    manifest = join(root, 'manifest.json')
  try {
    cpSync(join(import.meta.dirname, '../../../tests/fixtures/world-roots/v41'), root, {
      recursive: true,
    })
    writeFileSync(manifest, JSON.stringify({ url: 'clusters.json' }))
    const tables = { materials: [], textures: [], hlodMaterials: [] }
    writeFileSync(join(root, 'scene-tables.json'), JSON.stringify(tables))
    const weight = graphOf(manifest)
    assert.deepEqual([weight['graph cells'], weight['graph clusters']], [6, 72])
    assert.equal(weight['most clusters in a cell'], 56)
    const records = weight['heaviest cell record bytes']
    assert.ok(records > 188 * 56 && records < weight['graph file bytes'])
    const files = ['table', 'bin'].map((kind) => statSync(join(root, `world-roots.${kind}`)).size)
    assert.ok(weight['graph file bytes'] < files[0] + files[1], 'the pages are left out')
  } finally {
    rmSync(root, { recursive: true })
  }
})
