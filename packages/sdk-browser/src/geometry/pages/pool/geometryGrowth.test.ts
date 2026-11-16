// A growth of the float pool places the pooled blocks' table again after the wider vertices
// (`prepareWebgpuGeometry`): the table it replaces is freed, never left on the device; one written
// into the table held keeps it.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../../scene/host/graph/graph.fixture.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { prepareWebgpuGeometry } from './geometryPrepare.ts'
import type { PageRec } from '../../selection/types.ts'
import type { PooledTable } from '../../../modules/deformation/engine.ts'

/** A table's rows, as written: none named. */
const keys = new Float64Array(0)

test('a growth frees the pooled table it replaces and hands the new one', () => {
  const { device } = fakeDevice()
  const made: { freed: boolean }[] = []
  const pooledRows = () => ({
    floats: 0,
    rows: 1,
    upload: () => {
      const table = { freed: false }
      made.push(table)
      const buffer = { destroy: () => (table.freed = true) } as unknown as GPUBuffer
      return { table: buffer, count: 1, keys }
    },
  })
  const handed: unknown[] = []
  const { vertexPool, pooledDeformation } = prepareWebgpuGeometry(
    device,
    [{ attributes: G.triangleAttributes() }] as PageRec[],
    new Map(),
    undefined,
    (growth) => handed.push(growth.pooledDeformation),
    pooledRows,
  )
  assert.ok(pooledDeformation)
  vertexPool.place(G.triangleAttributes(), true) // past the room: the pool doubles
  assert.deepEqual(
    made.map((table) => table.freed),
    [true, false],
  )
  assert.equal(handed.length, 1)
  vertexPool.place(G.triangleAttributes(), true) // past six vertices: the pool doubles again
  assert.deepEqual(
    made.map((table) => table.freed),
    [true, true, false],
  )
  assert.equal(handed.length, 2)
})

test('a growth whose table is written into the one held keeps it: none made or freed, the same one handed', () => {
  const { device } = fakeDevice()
  const tables = { made: 0, freed: 0 }
  const fresh = () => (
    tables.made++,
    { destroy: () => void tables.freed++ } as unknown as GPUBuffer
  )
  const pooledRows = () => ({
    floats: 0,
    rows: 1,
    upload: (_d: GPUDevice, _b: number, _o: unknown, held?: PooledTable) => ({
      table: held?.table ?? fresh(),
      count: 1,
      keys,
    }),
  })
  const handed: unknown[] = []
  const { vertexPool, pooledDeformation } = prepareWebgpuGeometry(
    device,
    [{ attributes: G.triangleAttributes() }] as PageRec[],
    new Map(),
    undefined,
    (growth) => handed.push(growth.pooledDeformation?.table),
    pooledRows,
  )
  vertexPool.place(G.triangleAttributes(), true) // past the room: the pool doubles
  assert.deepEqual([tables, handed], [{ made: 1, freed: 0 }, [pooledDeformation?.table]])
})
