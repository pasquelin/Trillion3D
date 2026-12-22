// The double runs the transparent compaction at the workgroups the host dispatched, as a device
// does: a host that dispatches too few leaves groups uncounted here too, where the double once ran
// one thread for each the uniform counted whatever the dispatch. Its cut likewise marks a blended
// cluster only where the visible list had room, and descends the levels the cut dispatches.
import test from 'node:test'
import assert from 'node:assert/strict'
import { descentLevels, simulateComputeDispatch, writeVisibleList } from './fakeCompute.ts'
import type { PackedDag } from '../../../packages/sdk-browser/src/geometry/dag/types.ts'
import { CLUSTER_WORDS, HOT_FLAGS } from '../../../packages/sdk-browser/src/geometry/dag/layout.ts'
import { CLUSTER_TRANSPARENT } from '../../../packages/sdk-browser/src/geometry/dag/clusterFlags.ts'
import { VISIBLE_RECORD_WORDS } from '../../../packages/sdk-browser/src/geometry/dag/visible/layout.ts'
import { VISIBLE_HEADER_WORDS } from '../../../packages/sdk-browser/src/geometry/dag/visible/layout.fixture.ts'
import { indexOfRanks } from '../../../packages/sdk-browser/src/geometry/selection/placements.fixture.ts'
import { fakeDevice } from './fakeDevice.ts'
import { hasBit } from '../../../packages/math/src/scalar/bits.ts'
import { lcgRandom } from '../../../packages/math/src/sequence/random.ts'
import { COLD_TABLE } from '../../../packages/sdk-browser/src/geometry/dag/cut/cutTables.ts'
import { CELL_DRAW } from '../../../packages/sdk-browser/src/geometry/dag/worlds/worldLinks.ts'
import { createRecordTexture } from '../../../packages/sdk-browser/src/gpu/core/recordTexture.ts'
import { FRAME_HEAD } from '../../../packages/sdk-browser/src/blend/frame/frameHead.ts'
import { KEY_RECORD_WORDS, KEY_WORD } from '../../../packages/sdk-browser/src/blend/keyLayout.ts'
import { writeKeyRecords } from '../../../packages/sdk-browser/src/blend/keyRecords.ts'
import { VERDICT_WORDS } from '../../../packages/sdk-browser/src/blend/verdict/verdictLayout.ts'
import { VERDICT_BINDING } from '../../../packages/sdk-browser/src/blend/verdict/verdictWgsl.ts'
import { axisScene } from '../../../packages/sdk-browser/src/blend/verdict/verdictScene.fixture.ts'

const GROUPS = 100
/** Sitting in every group count before the pass: a count it did not write. */
const UNWRITTEN = 7

/** The compaction's group with `groupCount` groups of no entry, every count unwritten. */
function compaction() {
  const buffers = Array.from({ length: 9 }, () => new Uint32Array(1))
  buffers[1] = Uint32Array.of(0, GROUPS, 0, 0, 0, 0, 0, 0)
  buffers[3] = new Uint32Array(GROUPS).fill(UNWRITTEN)
  return {
    counts: buffers[3],
    bind: {
      entries: buffers.map((data, binding) => ({
        binding,
        resource: { buffer: { data: new Uint8Array(data.buffer) } },
      })),
    },
  }
}

test('the compaction counts the groups its dispatch reaches, and those alone', () => {
  // A workgroup a group: its lanes count the group's entries by the lane scan (`shader.ts`).
  const pipeline = { entryPoint: 'countTransparentGroups' }
  const reached = GROUPS / 2
  const short = compaction()
  simulateComputeDispatch(pipeline, short.bind, undefined, undefined, reached)
  assert.deepEqual([...short.counts.subarray(0, reached)], new Array(reached).fill(0))
  assert.deepEqual([...short.counts.subarray(reached)], new Array(GROUPS - reached).fill(UNWRITTEN))
  const whole = compaction()
  simulateComputeDispatch(pipeline, whole.bind, undefined, undefined, GROUPS)
  assert.deepEqual([...whole.counts], new Array(GROUPS).fill(0))
})

// A blended cluster takes its bit in the blend pass's mask where the list of visible clusters had
// room for it (`drawCluster`, `visibleAppend`): one it had none for is not drawn, and has none.
test('the double marks a blended cluster only where the visible list had room for it', () => {
  const pages = 3,
    cap = 2
  // Three clusters of one placement, all blended.
  const clusters = new Float32Array(pages * CLUSTER_WORDS)
  const ints = new Uint32Array(clusters.buffer)
  for (let page = 0; page < pages; page++)
    ints[page * CLUSTER_WORDS + HOT_FLAGS] = CLUSTER_TRANSPARENT
  const dag = {
    ...{ clusters, coldWords: new Float32Array(1), pageCount: pages },
    ...{ recordShift: new Uint32Array(1), rootBases: new Uint32Array(1) },
    pageIndex: indexOfRanks([0, 0, 0], 1),
  } as unknown as PackedDag
  const visible = new Uint32Array(VISIBLE_HEADER_WORDS + VISIBLE_RECORD_WORDS * cap)
  const mask = new Uint32Array(1)
  writeVisibleList(visible, cap, dag, [0, 1, 2], mask)
  assert.equal(mask[0], 0b011, 'the third found no room in the list: no bit')
})

// The double's descent reads the levels the cut dispatches and no more: a packing's level count, held
// to the deepest level a resident page needs (`residentLevels`), or every level of a DAG that counts
// none (the bindings').
test('the double’s descent reads the levels the cut dispatches', () => {
  const dag = (sizes: number[], resident?: number) =>
    ({
      levelSizes: Uint32Array.from(sizes),
      residentLevels: resident && (() => resident),
    }) as unknown as PackedDag
  assert.equal(descentLevels(dag([4, 3, 2])), 3, 'the count of its levels')
  assert.equal(descentLevels(dag([4, 3, 2], 2)), 2, 'held to the deepest a resident page needs')
  assert.equal(descentLevels(dag([])), undefined, 'a DAG that counts none reads them all')
})

/** The items the verdict's dispatch keeps among three in view: the first in cell 0, the second in
 *  cell 1, the third in none; the cells' words in the bound table, or no cell states named. */
function keptOfCells(cells?: readonly [number, number]) {
  const box = () => new Float64Array([-1, -1, -1, 1, 1, 1])
  const blendState = axisScene(lcgRandom(3), [box(), box(), box()])
  const { device } = fakeDevice()
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
  const table = createRecordTexture(device, COLD_TABLE, 8, usage)
  const keyed = Uint32Array.from(writeKeyRecords(blendState)),
    frame = Uint32Array.from(blendState.frameWords),
    keep = new Uint32Array(1)
  for (const cell of [0, 1]) {
    keyed[cell * KEY_RECORD_WORDS + KEY_WORD.cell] = cell
    keyed[cell * KEY_RECORD_WORDS + KEY_WORD.instance] = 0
  }
  if (cells) {
    frame[FRAME_HEAD.cellStates] = 5
    frame[FRAME_HEAD.cellCount] = 2
    table.write('Word', 5, 2, Uint32Array.from(cells).buffer, 0)
  }
  const buffer = (data: Uint32Array) => ({ buffer: { data: new Uint8Array(data.buffer) } })
  const resources = {
    keyed: buffer(keyed),
    draws: buffer(new Uint32Array(blendState.drawsPacked.length)),
    counts: buffer(new Uint32Array(4)),
    frame: buffer(frame),
    keep: buffer(keep),
    verdict: buffer(new Uint32Array(VERDICT_WORDS)),
    cells: table.texture.createView(),
  }
  const entries = Object.entries(resources).map(([name, resource]) => ({
    binding: VERDICT_BINDING[name as keyof typeof resources],
    resource,
  }))
  simulateComputeDispatch({ entryPoint: 'judgeBlendItems' } as never, { entries } as never)
  return [0, 1, 2].filter((item) => hasBit(keep, item))
}

test('the double’s frustum verdict reads the cells’ words from the table the dispatch binds', () => {
  assert.deepEqual(keptOfCells(), [0, 1, 2])
  assert.deepEqual(keptOfCells([CELL_DRAW.placements, 0]), [0, 2])
  assert.deepEqual(keptOfCells([0, CELL_DRAW.placements]), [1, 2])
})
