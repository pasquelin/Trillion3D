// A component's levels: one sample in 2^level kept, never resampled; sides collapsed onto a coarser
// neighbour's grid meet it bit for bit; holes leave their quads out; a region written again in place
// is the level built anew.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { collapseSide, levelIndices, levelLists, levelPlace, rewriteRegion } from './levelMesh.ts'
import { samplePosition } from './samples.ts'
import { positionKeys, samplesOf, sideVertices } from './terrain.fixture.ts'

test('level L keeps the samples one in 2^L apart, at their own positions, ring first', () => {
  const data = samplesOf([2, 1], 16, 0.5)
  const sample = new Float32Array(3)
  for (let level = 0; level < data.grid.levels; level++) {
    const lists = levelLists(data, 1, 0, level),
      { n, step } = levelPlace(data, 1, 0, level)
    const count = (n + 1) * (n + 1)
    assert.equal(lists.positions.length, 3 * count)
    const samples: string[] = []
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        samplePosition(data, 16 + i * step, j * step, sample, 0)
        samples.push(positionKeys(sample, [0])[0])
      }
    const all = Array.from({ length: count }, (_, v) => v)
    assert.deepEqual(positionKeys(lists.positions, all).sort(), samples.sort(), `level ${level}`)
    // The ring first: the 4n vertices on the border, then the inner ones.
    const border = new Set(
      [0, 1, 2, 3].flatMap((side) => sideVertices(lists.positions, side, [8, 0], 8)),
    )
    assert.deepEqual(
      [...border].sort((a, b) => a - b),
      all.slice(0, 4 * n),
      `ring, level ${level}`,
    )
    assert.equal(lists.indices.length, 6 * n * n)
    // Each vertex reads its sample's texel of the component's 17, at the texel's centre.
    for (let v = 0; v < count; v++) {
      const i = lists.positions[3 * v] / 0.5 - 16,
        j = lists.positions[3 * v + 2] / 0.5
      assert.deepEqual(
        [lists.uvs[2 * v], lists.uvs[2 * v + 1]],
        [(i + 0.5) / 17, (j + 0.5) / 17].map(Math.fround),
      )
    }
  }
})

test('two neighbours of any two levels meet on their shared side, positions and normals bit for bit', () => {
  const data = samplesOf([2, 1], 32)
  for (let a = 0; a < data.grid.levels; a++)
    for (let b = 0; b < data.grid.levels; b++) {
      const edge = Math.max(a, b)
      const left = levelLists(data, 0, 0, a),
        right = levelLists(data, 1, 0, b)
      collapseSide(data, left, levelPlace(data, 0, 0, a), 1, edge)
      collapseSide(data, right, levelPlace(data, 1, 0, b), 3, edge)
      const leftSide = sideVertices(left.positions, 1, [0, 0], 32),
        rightSide = sideVertices(right.positions, 3, [32, 0], 32)
      const keys = (lists: typeof left, vertices: number[]) =>
        new Set(positionKeys(lists.positions, vertices))
      assert.deepEqual(keys(left, leftSide), keys(right, rightSide), `levels ${a} and ${b}`)
      // Every distinct point of the side is a vertex of the coarser grid, its normal that grid's.
      assert.equal(keys(left, leftSide).size, (data.grid.grain >> edge) + 1)
      const normals = (lists: typeof left, vertices: number[]) =>
        new Map(
          vertices.map((v) => [
            positionKeys(lists.positions, [v])[0],
            positionKeys(lists.normals, [v])[0],
          ]),
        )
      assert.deepEqual(normals(left, leftSide), normals(right, rightSide), `normals ${a}, ${b}`)
    }
})

test('a hole leaves its quad out at level 0; a coarser quad goes only with every quad under it', () => {
  const data = samplesOf([1, 1], 16)
  const full = levelIndices(data, levelPlace(data, 0, 0, 0)).length
  data.holes[3 * 16 + 4] = 1
  data.holeCount = 1
  assert.equal(levelIndices(data, levelPlace(data, 0, 0, 0)).length, full - 6)
  const level1 = levelPlace(data, 0, 0, 1)
  assert.equal(levelIndices(data, level1).length, 6 * 8 * 8, 'three solid quads under it')
  for (const [u, v] of [
    [5, 3],
    [4, 2],
    [5, 2],
  ])
    data.holes[v * 16 + u] = 1
  data.holeCount = 4
  assert.equal(levelIndices(data, level1).length, 6 * 8 * 8 - 6, 'all four holes')
})

test('a region of samples written again in place is the level built anew', () => {
  const data = samplesOf([2, 2], 16)
  // One region across two components, one inside a component: a normal reads it from either side.
  for (const region of [[5, 7, 20, 9] as const, [21, 5, 23, 9] as const])
    for (let level = 0; level < data.grid.levels; level++) {
      const lists = levelLists(data, 1, 0, level),
        place = levelPlace(data, 1, 0, level)
      for (let j = region[1]; j <= region[3]; j++)
        for (let i = region[0]; i <= region[2]; i++) data.heights[j * data.grid.samplesX + i] += 1
      rewriteRegion(data, lists, place, region)
      const fresh = levelLists(data, 1, 0, level)
      assert.deepEqual(lists.positions, fresh.positions, `positions, level ${level}`)
      assert.deepEqual(lists.normals, fresh.normals, `normals, level ${level}`)
    }
})
