// What an HLOD cell's stand-in replaces (`world.diagnostic.hlodCellInfo`): its place in the chain,
// the HLOD 0 cells under it and the objects their cell files placed now hold, each named as
// `world.raycast` names a hit on it.
import '../../wasm/sdkWasm.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createCellDraws } from '../../geometry/partition/cellDraws.ts'
import { LoadedModel, placedNodeOf } from '../../session/world/models/loadedModel.ts'
import { cellInfo, hlodCellInfo } from './hlodCellInfo.ts'
import { CELL_CHAIN } from './hlodChain.fixture.ts'

/** A model whose source holds `names`, by their source ranks, and the cell files a partition of it
 *  placed now: file 10 in HLOD 0 cell 0 placing the door and the roof, file 11 in cell 1 the tree,
 *  file 12 in no layer the well, file 13 in cell 2 the roof again and a node of no graph node. */
function placed() {
  const source = new Group()
  const nodes = ['door', 'roof', 'tree', 'well'].map((name) => {
    const node = new Object3D()
    node.name = name
    source.add(node)
    return node
  })
  const model = new LoadedModel({
    ...{ base: 'file:///c/', manifestUrl: 'file:///c/m.json', metadataUrl: 'file:///c/c.json' },
    metadata: { primitives: [] } as never,
    scene: { source, nodes, partitions: [], associations: new Map(), textureCaches: [] } as never,
  })
  const draws = createCellDraws()
  draws.place(10, Uint32Array.of(0, 1), 0)
  draws.place(11, Uint32Array.of(2), 1)
  draws.place(12, Uint32Array.of(3), -1)
  draws.place(13, Uint32Array.of(1, 9), 2)
  return { model, placements: [[model, [{ draws }]]] as const, draws }
}

test("a cell's info: its levels, parent, children, the HLOD 0 cells under it and their objects placed", () => {
  const { model, placements, draws } = placed()
  const names = (cell: number) => cellInfo(CELL_CHAIN, cell, placements)!.objects.map((o) => o.name)
  const { objects, ...facts } = cellInfo(CELL_CHAIN, 3, placements)!
  assert.deepEqual(facts, { level: 1, actorLevel: 2, parent: 4, children: [0, 1], leaves: [0, 1] })
  assert.deepEqual(names(3), ['door', 'roof', 'tree'])
  // Compared by identity: a node is never printed whole, its graph and buffers with it.
  const named = [0, 1, 2].map((rank) => placedNodeOf(model, model, rank))
  assert.ok(
    objects.length === 3 && objects.every((node, at) => node === named[at]),
    "each the node a hit on it names, the placed model's own",
  )
  const top = cellInfo(CELL_CHAIN, 4, placements)!
  assert.deepEqual(
    [top.actorLevel, top.parent, top.children, top.leaves],
    [-1, -1, [2, 3], [0, 1, 2]],
  )
  // The roof is listed once; a row of no graph node is the placed model, as a hit on it is named.
  assert.deepEqual(names(4), ['door', 'roof', 'tree', ''])
  assert.ok(top.objects[3] === model, 'the placed model')
  const leaf = cellInfo(CELL_CHAIN, 0, placements)!
  assert.deepEqual([leaf.level, leaf.actorLevel, leaf.children, leaf.leaves], [0, 1, [], [0]])
  // A file let go is no longer listed: only what is placed now.
  draws.leave(10)
  assert.deepEqual(names(3), ['tree'])
  assert.ok(cellInfo(CELL_CHAIN, 5, placements) === null, 'no such cell')
  assert.ok(hlodCellInfo(undefined, [model], 0) === null, 'a world drawing no chain')
})
