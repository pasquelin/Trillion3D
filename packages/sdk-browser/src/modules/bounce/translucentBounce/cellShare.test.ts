// The cells a workgroup of the trace shares (`giCellShare`), from whatever cell the window of an image begins at: each cone reads the setup of its own
// cell, and no cell past the window is set up.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { TRANSLUCENT_BOUNCE_GROUP as SIDE } from '../../../lighting/translucentBounce/layout.ts'
import { GI_SHARED_WGSL } from './traceWgsl.ts'

/** The noise of the cell `x`, `y`: itself, so that a cone tells whose setup it read. */
const own = ([x, y]: number[]) => [x!, y!]

test('a cone reads the setup of its own cell wherever the window begins, and none past its end', () => {
  for (const side of [1, 2, 3, 4])
    for (const from of [0, 1, 5, 8, 11]) {
      const end = from + 5,
        set: number[][] = [],
        empty = () => new Array<unknown>(16).fill(0)
      const run = shaderRun<{
        giConeTexel: (at: number[]) => number[]
        giCellShare: (id: number[], lane: number) => { seen: boolean; noise: number[] }
      }>(GI_SHARED_WGSL, ['giConeTexel', 'giCellShare'], {
        gi: { grid: [32, 32, 4, 0], window: [from, from, end, end], trace: [side, 0, 0, 0] },
        ...{ giSeen: empty(), giNoise: empty(), giStartOf: empty() },
        ...{ giReachOf: empty(), giCacheOf: empty() },
        ...{ giOrigin: 0, giReach: 0, cacheNow: 0 },
        giVisible: () => true,
        giCellSetup: (cell: number[]) => void set.push(cell),
        giCellNoise: own,
        workgroupBarrier: () => {},
      })
      for (let group = 0; group * SIDE < 5 * side; group++) {
        const lanes = Array.from({ length: SIDE * SIDE }, (_, lane) => ({
          lane,
          id: run.giConeTexel([group * SIDE + (lane % SIDE), Math.floor(lane / SIDE), 0]),
        }))
        // The lanes up to the barrier, then past it.
        for (const { lane, id } of lanes) run.giCellShare(id, lane)
        for (const { lane, id } of lanes) {
          const cell = [Math.floor(id[0]! / side), Math.floor(id[1]! / side)],
            { seen, noise } = run.giCellShare(id, lane)
          assert.equal(seen, cell[0]! < end && cell[1]! < end)
          if (seen) assert.deepEqual([...noise], cell, `${side} cones a side from ${from}`)
        }
      }
      for (const [x, y] of set) assert.ok(x! >= from && x! < end && y! >= from && y! < end)
    }
})
