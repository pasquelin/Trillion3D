import assert from 'node:assert/strict'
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

test('a point of no cooked scene, or of one not cooked, has no graph', () => {
  assert.deepEqual([graphOf(null), graphOf('world-hlod-7')], [{}, {}])
})
