// What the engine drew at an instant, from its frame's metrics, and what the world could not draw;
// the words that moved between two censuses: the nodes, lights and refusals exactly, the streamed
// counts past a quarter, and for images at two scales the exact words alone (#1598).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  censusMoves,
  censusOf,
  censusText,
  newRefusals,
  nodesOf,
  refuseNewRefusals,
  refusalsOf,
} from './census.ts'

const metrics = {
  clusters: 9120,
  drawnTriangles: 2_400_000,
  residentPages: 1208,
  transparentMeshes: 3,
  lightsActive: 2,
  drawCalls: 41,
  textureTilesResident: 1226,
  textureTilesRefused: 0,
  geometryPoolSaturated: 0,
  gpuFrameMs: 9.6,
}

test("a census is read from a frame's metrics, the scene's node count and the world's refusals", () => {
  const census = censusOf(metrics, nodesOf('57:abcdef'), 0)
  assert.deepEqual(census, {
    nodes: 57,
    refused: 0,
    clusters: 9120,
    triangles: 2_400_000,
    pages: 1208,
    transparents: 3,
    lights: 2,
    drawCalls: 41,
    tiles: 1226,
    tilesRefused: 0,
    pagesUnheld: 0,
  })
  assert.deepEqual(censusOf({ clusters: null }), {}, 'a count not read yet is left out')
  assert.equal(censusText(undefined), '—')
  assert.match(censusText(census), /^nodes 57, refused 0, clusters 9120, /)
})

test('the words that moved: nodes, lights and refusals exactly, the streamed counts past a quarter', () => {
  const held = censusOf(metrics, 57, 0)
  assert.deepEqual(
    censusMoves(held, censusOf({ ...metrics, clusters: 10_000 }, 57, 0)),
    [],
    'streaming moves a count a little',
  )
  assert.deepEqual(
    censusMoves(held, censusOf({ ...metrics, clusters: 4500, drawnTriangles: 1_100_000 }, 57, 0)),
    ['clusters 9120→4500', 'triangles 2400000→1100000'],
    'half the scene not drawn',
  )
  assert.deepEqual(censusMoves(held, censusOf({ ...metrics, lightsActive: 1 }, 56, 0)), [
    'nodes 57→56',
    'lights 2→1',
  ])
  assert.deepEqual(
    censusMoves(held, { clusters: 1 }),
    ['clusters 9120→1'],
    'a word one lacks moves none',
  )
  // A small object whose cut was refused: still a node, its clusters within a quarter — the
  // refusal the world says is what moves.
  const small = censusOf({ ...metrics, clusters: 9000 }, 57, 1)
  assert.deepEqual(censusMoves(held, small), ['refused 0→1'])
  // Images at two scales: the cut's counts are the scale's, the exact words are held alone.
  assert.deepEqual(censusMoves(held, censusOf({ ...metrics, clusters: 3000 }, 57, 0), true), [])
  assert.deepEqual(censusMoves(held, small, true), ['refused 0→1'])
})

test('what the world could not draw is read beside a session refused at its opening, and a new one ends by name', () => {
  const world = {
    diagnostic: {
      error: new Error('SDK_WASM_CONTRACT: the kernels module was built for other layouts'),
      refused: Array.from({ length: 10 }, (_, k) => ({ what: `mesh ${k}`, reason: 'cut failed' })),
    },
  }
  const { count, first } = refusalsOf(world)
  assert.equal(count, 11)
  assert.equal(first.length, 8, 'the first eight kept')
  assert.equal(
    first[0],
    'session: SDK_WASM_CONTRACT: the kernels module was built for other layouts',
  )
  assert.equal(first[1], 'mesh 0: cut failed')
  assert.deepEqual(refusalsOf({ diagnostic: {} }), { count: 0, first: [] })
  assert.deepEqual(newRefusals(['a: x'], ['a: x', 'b: y']), ['b: y'])
  assert.doesNotThrow(() => refuseNewRefusals('the references', ['a: x'], ['a: x']))
  assert.throws(() => refuseNewRefusals('the references', ['a: x'], ['a: x', 'b: y']), {
    message:
      "BENCH_WORLD_REFUSED: the references: the world could not draw one thing the anchor's world drew: b: y",
  })
  // An anchor that refused nothing is still an anchor: what its world drew is what is held.
  assert.throws(
    () => refuseNewRefusals('the references', [], ['b: y', 'c: z']),
    /could not draw 2 things the anchor's world drew: b: y; c: z$/,
  )
  assert.throws(
    () => refuseNewRefusals('the view x', null, ['b: y']),
    /^Error: BENCH_WORLD_REFUSED: the view x: the world could not draw one thing the page asked for: b: y$/,
  )
})
