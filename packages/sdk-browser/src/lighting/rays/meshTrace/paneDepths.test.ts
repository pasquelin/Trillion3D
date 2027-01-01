// The panes' depths of a column of the grid (`msdfPaneDepths`, the shipped text run by `shaderRun`) against the pixels read one by one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { MESH_GRID_PANE_DEPTHS_WGSL } from './cullWgsl.ts'
import { PANE_DEPTH_WORDS } from './layout.ts'
import { maxOf, minOf } from '../../../../../math/src/sequence/lists.ts'

/** Pixels a side of a column, and the columns of the grid. */
const SIDE = 16
const COLUMNS = [3, 2] as const
/** The view, which ends on odd pixels inside the last columns, in larger textures whose pixels past it hold panes too. */
const VIEW = [41, 27] as const
const TEXTURE = [48, 32] as const

const bitsOf = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]!
/** A fixed draw in 0 to 1 for a pixel. */
const drawn = (x: number, y: number, turn: number) =>
  (((x * 73856093) ^ (y * 19349663) ^ (turn * 83492791)) >>> 0) / 2 ** 32
/** Whether a pane covers the pixel: a part of them, none in the second column. */
const covers = (x: number, y: number) =>
  (x >= VIEW[0] || y >= VIEW[1] || drawn(x, y, 1) < 0.2) && !(x >= SIDE && x < 2 * SIDE)
/** The device depth of a pixel: past the view, nearer and farther than any in it. */
const depthOf = (x: number, y: number) =>
  Math.fround(x >= VIEW[0] || y >= VIEW[1] ? (x % 2 ? 0.99 : 0.001) : 0.1 + 0.8 * drawn(x, y, 2))

test('each column of the grid is told its nearest and its farthest pane, the pixels past the view left out, the flags read four at once', () => {
  let flagsRead = 0
  const scatterCount = new Array<number>(1 + PANE_DEPTH_WORDS * COLUMNS[0] * COLUMNS[1]).fill(0)
  const run = shaderRun<{ msdfPaneDepths: (column: number[], local: number[]) => void }>(
    MESH_GRID_PANE_DEPTHS_WGSL,
    ['msdfPaneDepths'],
    {
      msdf: { grid: [...COLUMNS, 1, Math.log2(SIDE)], view: [...VIEW, 0, 0] },
      scatterCount,
      paneFlags: 'flags',
      paneDepth: 'depth',
      panePoint: {},
      textureDimensions: () => [...TEXTURE],
      textureLoad: (texture: string, [x, y]: number[]) => {
        if (texture === 'depth') return depthOf(x!, y!)
        flagsRead++
        return [covers(x!, y!) ? 1 : 0, 0, 0, 0]
      },
    },
  )
  for (let row = 0; row < COLUMNS[1]; row++)
    for (let column = 0; column < COLUMNS[0]; column++) {
      for (let k = 0; k < 64; k++) run.msdfPaneDepths([column, row, 0], [k % 8, k >> 3, 0])
      const depths: number[] = []
      for (let y = row * SIDE; y < Math.min((row + 1) * SIDE, VIEW[1]); y++)
        for (let x = column * SIDE; x < Math.min((column + 1) * SIDE, VIEW[0]); x++)
          if (covers(x, y)) depths.push(depthOf(x, y))
      const at = 1 + PANE_DEPTH_WORDS * (row * COLUMNS[0] + column)
      const told = depths.length ? [bitsOf(maxOf(depths)), ~bitsOf(minOf(depths)) >>> 0] : [0, 0]
      assert.deepEqual([scatterCount[at], scatterCount[at + 1]! >>> 0], told, `${column}, ${row}`)
    }
  // Four a gather, over the pixels of the view, its odd last row and column taken with the ones past them.
  assert.equal(flagsRead, (VIEW[0] + 1) * (VIEW[1] + 1))
})
