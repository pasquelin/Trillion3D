// A surface read wearing a graph while the material graph's compiler is absent (`compilerHolds`,
// `materialHold.ts`): a graph written in place keeps the record and the rows the surface wore, a
// surface first read is read as one with no graph; each is written again at the first follow after
// the compiler arrived — held there as any write in place is while its classes compile — and handed
// as released once its rows took the values, as at a hold's end. No fixture holds the compiler here:
// the family is the test's own (`servedFamily`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMaterialTable } from './materialTable.ts'
import { F, landWhenTold, layers, sentWords } from './materialTable.fixture.ts'
import { MATERIAL_RECORD_WORDS } from './materialLayout.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'

/** A surface graph whose base colour is a parameter. */
function tinted() {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.vectorParameter('tint', [1, 0.5, 0.25, 1]) as never)
  return graph
}

/** What a surface with no graph shows: no program on its rows, no block of values on its record. */
const PLAIN = { rows: undefined, block: false }

/** A table on a fake device, the family of the compiler served behind a gate; what its record of a
 *  surface and the rows it wears name of a graph, read once uploaded; the surfaces it hands as
 *  released now (`followReleased`). */
function compilingTable() {
  const served = servedFamily('materialGraph', () => import('../graph/graphCode.ts'))
  const { device, textureWrites } = fakeDevice()
  const table = createMaterialTable()
  const l = layers()
  const read = (surface: PageSurface) => {
    const seen = table.surface(surface, l)
    table.viewFor(device)
    const header = sentWords(textureWrites)[seen.rank * MATERIAL_RECORD_WORDS + F.graph]
    return { rows: seen.row.graph?.id, block: header > 0 }
  }
  const released = () => {
    let handed: object[] = []
    table.followReleased((_: undefined, surfaces) => void (handed = [...surfaces]), undefined)
    return handed
  }
  /** The compiler let through and arrived. */
  const arrived = async () => {
    served.open()
    await served.demand.settled()
    assert.equal(served.demand.arrived, true)
  }
  return { served, table, l, read, released, arrived }
}

test('a graph written in place while the compiler is on its way keeps the record and rows the surface wore; once it arrived they wait for its classes, then take it, released once', async () => {
  const { served, table, l, read, released, arrived } = compilingTable()
  try {
    const classes = landWhenTold(table)
    const surface = G.standardSurface()
    assert.deepEqual(read(surface), PLAIN)
    // Its journal opened: the writes from now on are heard.
    table.follow(l)
    surface.graph = tinted()
    surfaceWritten(surface)
    assert.equal(table.follow(l), false, 'held for the compiler: no row to write')
    assert.deepEqual(read(surface), PLAIN, 'the record and the rows it wore')
    assert.equal(served.asked(), 1, 'the compiler asked')
    assert.equal(classes.asked.length, 0, 'no class asked of a graph not compiled')
    await arrived()
    assert.equal(table.follow(l), false, 'arrived: held now as its classes compile')
    assert.equal(classes.asked.length, 1, 'its move told once')
    assert.deepEqual(read(surface), PLAIN)
    assert.deepEqual(released(), [], 'none released while held')
    classes.compiled = true
    assert.equal(table.follow(l), true, 'its rows written once its classes landed')
    const now = read(surface)
    assert.ok(now.rows !== undefined && now.block, 'the record and the rows of its graph')
    assert.deepEqual(released(), [surface], 'released once')
    assert.deepEqual(released(), [])
  } finally {
    served.restore()
  }
})

test('a surface first read while the compiler is on its way is read as one with no graph, and written with it once it arrived, released once', async () => {
  const { served, table, l, read, released, arrived } = compilingTable()
  try {
    const surface = G.standardSurface({ graph: tinted() })
    assert.deepEqual(read(surface), PLAIN, 'no program: drawn as a surface with no graph')
    assert.equal(served.asked(), 1, 'the compiler asked')
    // Its first read followed: nothing of it is written again before the compiler arrived.
    table.follow(l)
    assert.equal(table.follow(l), false, 'nothing to write before it arrived')
    await arrived()
    assert.equal(table.follow(l), true, 'written again once it arrived: its rows move')
    const now = read(surface)
    assert.ok(now.rows !== undefined && now.block, 'the record and the rows of its graph')
    assert.deepEqual(released(), [surface], 'released once: the scene moved in place')
    assert.deepEqual(released(), [])
  } finally {
    served.restore()
  }
})
