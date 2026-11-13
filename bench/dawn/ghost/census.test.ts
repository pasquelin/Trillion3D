// What the engine drew at an instant, from its frame's metrics, and the words that moved between
// two censuses: the objects, lights and refusals exactly, the streamed counts past a quarter (#1598).
import test from 'node:test'
import assert from 'node:assert/strict'
import { censusMoves, censusOf, censusText, nodesOf } from './census.ts'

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

test("a census is read from a frame's metrics and the scene's node count", () => {
  const census = censusOf(metrics, nodesOf('57:abcdef'))
  assert.deepEqual(census, {
    objects: 57,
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
  assert.match(censusText(census), /^objects 57, clusters 9120, /)
})

test('the words that moved: the objects and lights exactly, the streamed counts past a quarter', () => {
  const held = censusOf(metrics, 57)
  assert.deepEqual(censusMoves(held, censusOf({ ...metrics, clusters: 10_000 }, 57)), [], 'streaming moves a count a little')
  assert.deepEqual(
    censusMoves(held, censusOf({ ...metrics, clusters: 4500, drawnTriangles: 1_100_000 }, 57)),
    ['clusters 9120→4500', 'triangles 2400000→1100000'],
    'half the scene not drawn',
  )
  assert.deepEqual(censusMoves(held, censusOf({ ...metrics, lightsActive: 1 }, 56)), [
    'objects 57→56',
    'lights 2→1',
  ])
  assert.deepEqual(censusMoves(held, { clusters: 1 }), ['clusters 9120→1'], 'a word one lacks moves none')
})
