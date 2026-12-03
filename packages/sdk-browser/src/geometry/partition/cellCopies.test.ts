// The one cell of a partition placed at every copy of a model's instances (`cellCopies.ts`): each
// copy takes a row of each node's mesh beside the rows the cells place, the row lying at its copy
// in no cell file nor HLOD cell, seated as a cell seats its node; the rows the copies hold are
// summed with every placement's view as the rows are sized, and given back parked.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { rowDrawDistance } from '../../placement/rows/rows.ts'
import { createCellCopies } from './cellCopies.ts'
import { cellCopyKit } from './cellCopyKit.ts'
import { createCellPlacements } from './placements.ts'
import { summedNeeds, type PartitionShare } from './cellShare.ts'
import { capacityOf, placedMesh, sizeRows, type RowLink } from './rows.ts'
import { filedCell, rowCell, rowPlacement } from './rowCells.ts'
import { createWebgpuBlendState, type BlendGpuItem } from '../../blend/state.ts'
import { writeKeyRecords } from '../../blend/keyRecords.ts'
import { KEY_FILED, KEY_WORD } from '../../blend/keyLayout.ts'
import {
  between,
  cellUrl,
  decodeHere,
  io,
  noBudget,
  opened,
  settled,
  world,
} from './cells.fixture.ts'

/** A mesh of two primitives, 2 rows; a partition's share holding none; a cell of two nodes drawing
 *  that mesh at the root, the second drawn within 50 m of its own. */
function oneCell() {
  const links: RowLink[] = [
    { meshes: 4, primitives: 0 },
    { meshes: 4, primitives: 1 },
  ]
  const meshes = new Map([[4, placedMesh(links)]])
  sizeRows(meshes, new Map([[4, 2]]))
  const share: PartitionShare = { needs: new Map(), copies: new Map(), admitted: new Map() }
  const root = G.mesh()
  const content = {
    nodes: 2,
    ranks: Int32Array.of(-1, 4, -1, 4),
    locals: new Float64Array(32),
    tracks: Int32Array.of(-1, -1),
    sources: new Uint8Array(2),
    sourceNodes: Uint32Array.of(10, 11),
    drawDistances: Float32Array.of(0, 0, 0, 0, 50, 1),
  }
  const parts = { inputs: { root, parents: [], meshes }, share }
  const copies = createCellCopies(cellCopyKit, parts, content, 'scene-cell-0.json')
  return { links, meshes, share, root, copies }
}

test('each copy takes a row of each node beside the cells’ rows, lying at its copy in no cell', () => {
  const { links, meshes, share, root, copies } = oneCell()
  const mesh = meshes.get(4)!
  // A partition's placement asks both rows first.
  share.needs.set(
    createCellPlacements(root, [], meshes, {}, () => 0),
    new Map([[4, 2]]),
  )
  const owner = {}
  const rows = copies.take(owner, 5, 3)!
  assert.equal(rows.length, 6, 'copy c’s node j at c · 2 + j')
  assert.equal(new Set(rows).size, 6, 'a row of its own each')
  assert.deepEqual(share.copies.get(owner), new Map([[4, 6]]), 'held in the share')
  assert.ok(capacityOf(mesh) >= 8, 'grown for every view and every copy')
  assert.ok(mesh.free.length >= 2, 'the placement’s rows still free')
  assert.equal(summedNeeds(share).get(4), 8)
  for (const link of links)
    for (let copy = 0; copy < 3; copy++)
      for (let node = 0; node < 2; node++) {
        const index = rows[copy * 2 + node]!,
          at = rowCell(link.placements!, index)!
        assert.deepEqual(
          [at.cell, at.node, at.instance, at.hlod, at.proxy, at.source],
          [-1, node, 5 + copy, -1, false, 10 + node],
        )
        assert.equal(rowPlacement({ rows: link.placements!, index }), 5 + copy)
        assert.equal(filedCell(at), undefined, 'in no cell file nor actor: always drawn')
      }
  const far = rowDrawDistance({ rows: links[1]!.placements!, index: rows[3]! })
  assert.deepEqual(far, { min: 0, max: 50, perInstance: true }, 'its node’s own distances seated')
  const free = mesh.free.length
  copies.give(owner, rows)
  assert.equal(mesh.free.length, free + 6, 'given back')
  assert.ok(!share.copies.has(owner))
  for (const index of rows) {
    assert.equal(links[0]!.placements!.live[index], 0, 'parked')
    assert.equal(rowCell(links[0]!.placements!, index), undefined, 'lying nowhere')
    assert.equal(rowDrawDistance({ rows: links[0]!.placements!, index }), undefined)
  }
})

test('a partition sized after copies took their rows sizes for both: its cells find theirs', async () => {
  const { cells, links, bytes } = world()
  const near = await decodeHere(bytes(cellUrl('near.json')), cellUrl('near.json'))
  // Ten copies of the near cell's two nodes take every row the mesh holds.
  // The parts the partition lent at its making, as the copies' family is handed them.
  const parts = cellCopyKit.partsOf(cells)!
  const rows = createCellCopies(cellCopyKit, parts, near, cellUrl('near.json')).take({}, 1, 10)!
  assert.equal(capacityOf({ links, nodes: [], free: [], casting: [] }), rows.length)
  // The partition sized for every node, as a session opens it, then framed between its cells.
  await opened(cells, bytes, false, [1e9, 0, 0])
  const { port, held: read } = io(bytes)
  for (const name of ['near.json', 'far.json']) read.add(cellUrl(name))
  await settled(cells, between, port, noBudget)
  const { held, waiting } = cells.stats()
  assert.deepEqual([held, waiting], [2, 0], 'both cells placed, none short of rows')
  assert.ok(
    rows.every((row) => rowCell(links[0]!.placements!, row)?.cell === -1),
    'copies kept',
  )
})

test('a session that grows no row for the copies leaves every row and the share as they were', () => {
  const { meshes, share, copies } = oneCell()
  const refused = { growsInPlace: () => false, growPlacements: () => {} }
  assert.equal(copies.take({}, 1, 4, refused), undefined)
  assert.equal(capacityOf(meshes.get(4)!), 2)
  assert.equal(share.copies.size, 0)
})

test('a see-through copy lies in no file: its key record is unlinked, drawn whatever the world', () => {
  const { links, copies } = oneCell()
  const [index] = copies.take({}, 1, 1)!
  const state = createWebgpuBlendState()
  const placement = { rows: links[0]!.placements!, index },
    item = { placement, priority: 0, bounds: new Float64Array(6) }
  state.blendGpu.push(item as unknown as BlendGpuItem)
  // A world of 4 instances, its file slots naming every file: the copy is the second instance's.
  const words = writeKeyRecords(state, () => 3, 4)
  assert.equal(words[KEY_WORD.flags]! & KEY_FILED, 0, 'in no cell file')
  assert.equal(words[KEY_WORD.cell], 0xffffffff, 'in no HLOD 0 cell')
  assert.equal(state.keyFiled, false)
})
