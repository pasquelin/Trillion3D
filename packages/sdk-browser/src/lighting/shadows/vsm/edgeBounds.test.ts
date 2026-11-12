// The edge bounds of the pool (`edgeBoundsWgsl.ts`), run from the shipped WGSL: the selection lists the
// pages of a sun's maps whose slice 0 the frame cleared, drew or merged, and no other; the build keeps the
// nearest and the farthest word of every 4×4 texels of each, read back as their depths; a word never
// written, or one that is no depth, is no bound. The frame dispatches the build by its own arguments, behind
// the merge's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import { pipelinesSettled } from '../../deferred/compileLedger.ts'
import { encodeVsmAfterRaster } from './pageManagementEncode.ts'
import { createVsmResources } from './resources.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { mulberry32 } from '../../../../../math/src/sequence/random.ts'
import { f32Bits, fromF32Bits } from '../../../../../math/src/float/bits.ts'
import { maxOf, minOf } from '../../../../../math/src/sequence/lists.ts'
import { vsmPhysicalPageKernels } from './physicalPagesWgsl.ts'
import { vsmLayout } from './layout.ts'
import { VSM_EDGE_ARGS_WORD } from './edgeBoundsWgsl.ts'

const LAYOUT = vsmLayout({ coverMode: 'suns', fullMapCapacity: 1, poolPages: 256 })
const KERNELS = vsmPhysicalPageKernels(LAYOUT)
const K = wgslConstants(KERNELS.edgeBuild.code)
const VSM = {
  poolPages: LAYOUT.poolPages,
  poolRowShift: LAYOUT.poolRowShift,
  poolRowMask: LAYOUT.poolRowMask,
}
const PAGE = K.VSM_PAGE_TEXELS
const TILES = PAGE / 4

/** The maps' records: a sun's level, then a spot's map. */
const SUN = 0,
  SPOT = 1
const RECORDS = [{ lightKind: K.LIGHT_KIND_DIRECTIONAL }, { lightKind: K.LIGHT_KIND_SPOT }]

/** The selection of a pool whose pages carry `flags`, held by a sun's map unless `maps` names one
 *  (`classic` maps or not): the merge's and the build's arguments, and the pages each lists. */
function selected(flags: number[], classic = false, maps: number[] = []) {
  const layout = vsmLayout({ coverMode: 'suns', fullMapCapacity: 1, poolPages: 256, classic })
  const clearArgs = [16, 0, 1, 0, 16, 0, 1, 0],
    listed = new Map<number, number>()
  const run = shaderRun<{ vsmSelectMerges(id: number[]): void }>(
    vsmPhysicalPageKernels(layout).selectMerges.code,
    ['vsmSelectMerges'],
    {
      ...K,
      vsm: { poolPages: flags.length },
      vsmPoolPageInfo: flags.map((word, k) => ({ flags: word, mapId: maps[k] ?? SUN })),
      vsmProjectionData: RECORDS,
      vsmClearArgs: clearArgs,
      vsmPagesToClearStore: (slot: number, page: number) => void listed.set(slot, page),
    },
  )
  for (let k = 0; k < flags.length; k++) run.vsmSelectMerges([k, 0, 0])
  const list = (from: number, count: number) =>
    Array.from({ length: count }, (_, k) => listed.get(from + k))
  return {
    merges: list(0, clearArgs[1]!),
    edges: list(flags.length, clearArgs[VSM_EDGE_ARGS_WORD + 1]!),
    args: clearArgs,
  }
}

test('the build lists every page of a sun the frame cleared, drew or merged, held and seen, and no other', () => {
  const [W, D, S, U, V] = [
    K.VSM_PAGE_WANTED,
    K.VSM_META_DYNAMIC_DRAWN,
    K.VSM_META_STATIC_DRAWN,
    K.VSM_META_UNSEEN,
    K.VSM_META_VIEW_UNCACHED,
  ]
  const pages = [
    W | D, // its dynamic layer cleared or drawn
    W | S, // its static layer drawn: merged
    W, // kept as it was
    W | D | U, // unseen: its marks are an older frame's
    D, // held by no map
    W | V | D, // a map drawn whole into slice 0
    W | D | S,
    W | D | S, // a spot's: no window of a local map reads its bounds (`vsmPcfEdge`)
  ]
  const maps = [SUN, SUN, SUN, SUN, SUN, SUN, SUN, SPOT]
  const { merges, edges, args } = selected(pages, false, maps)
  assert.deepEqual(edges, [0, 1, 5, 6])
  assert.deepEqual(merges, [1, 6, 7], 'the merges are the ones they were')
  assert.deepEqual(args.slice(VSM_EDGE_ARGS_WORD), [16, 4, 1, 0], 'the (16, pages, 1) of the build')
  // Classic maps take no filtered read: nothing is listed for them.
  assert.deepEqual(selected(pages, true, maps).edges, [])
})

/** The build over pool page `poolIndex` listed alone, its slice-0 words `word(x, y)`: its bounds' words. */
function built(poolIndex: number, word: (x: number, y: number) => number) {
  const bounds = new Map<number, number>()
  const run = shaderRun<{ vsmEdgeBuild(local: number[], group: number[]): void }>(
    KERNELS.edgeBuild.code,
    ['vsmEdgeBuild'],
    {
      ...K,
      vsm: VSM,
      vsmPagesToClearLoad: (i: number) => (i === VSM.poolPages ? poolIndex : -1),
      vsmPoolLoad: (t: number[], slice: number) => {
        assert.equal(slice, 0, 'slice 0: the layer the readers sample')
        const page = (t[1]! >> 7) * 128 + (t[0]! >> 7)
        assert.equal(page, poolIndex)
        return word(t[0]! & (PAGE - 1), t[1]! & (PAGE - 1))
      },
      vsmEdgeBoundsStore: (i: number, value: number) => void bounds.set(i, value),
    },
  )
  for (let group = 0; group < 16; group++)
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) run.vsmEdgeBuild([x, y, 0], [group, 0, 0])
  return bounds
}

const read = shaderRun<{
  vsmEdgeNearest(word: number): number
  vsmEdgeWord(...a: unknown[]): number
}>(KERNELS.edgeBuild.code, ['vsmEdgeNearest', 'vsmEdgeWord'], { ...K })

test('the build keeps the nearest and the farthest depth of every 4×4 texels of the page', () => {
  const random = mulberry32(1555)
  const depths = Array.from({ length: PAGE * PAGE }, () => Math.fround(random() ** 2))
  const poolIndex = 130
  const bounds = built(poolIndex, (x, y) => f32Bits(depths[y * PAGE + x]!))
  assert.equal(bounds.size, 2 * TILES * TILES, 'every tile, two words')
  for (let ty = 0; ty < TILES; ty++)
    for (let tx = 0; tx < TILES; tx++) {
      const tile: number[] = []
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) tile.push(depths[(4 * ty + y) * PAGE + 4 * tx + x]!)
      const at = read.vsmEdgeWord(poolIndex, [tx, ty])
      assert.equal(at, 2 * ((poolIndex * TILES + ty) * TILES + tx))
      assert.equal(read.vsmEdgeNearest(bounds.get(at)!), maxOf(tile), `nearest ${tx},${ty}`)
      assert.equal(fromF32Bits(bounds.get(at + 1)!), minOf(tile), `farthest ${tx},${ty}`)
    }
})

test('a word never written is no bound, nor is a tile holding a word that is no depth', () => {
  // The buffer's zero: the nearest +∞ (no texel compares lit by it), the farthest 0 (the least depth held).
  assert.equal(read.vsmEdgeNearest(0), Infinity)
  assert.equal(fromF32Bits(0), 0)
  const bounds = built(3, (x, y) => (x === 5 && y === 9 ? 0xffffffff : f32Bits(0.5)))
  const at = read.vsmEdgeWord(3, [1, 2])
  assert.equal(read.vsmEdgeNearest(bounds.get(at)!), Infinity)
  assert.equal(fromF32Bits(bounds.get(at + 1)!), -Infinity)
  // Its neighbours keep theirs.
  const next = read.vsmEdgeWord(3, [2, 2])
  assert.deepEqual(
    [read.vsmEdgeNearest(bounds.get(next)!), fromF32Bits(bounds.get(next + 1)!)],
    [0.5, 0.5],
  )
})

/** The indirect dispatches a frame's post render (`encodeVsmAfterRaster`) reads from the clears' arguments, on a set of
 *  `classic` maps or not, once its pipelines are compiled: each kernel's entry and the byte its arguments start at. */
async function afterRaster(classic: boolean) {
  const fake = fakeDevice({
    limits: { maxStorageBuffersPerShaderStage: 10, maxStorageBufferBindingSize: 1 << 27 },
  })
  const layout = { coverMode: 'suns', fullMapCapacity: 1, poolPages: 256, classic } as const
  const res = createVsmResources(fake.device, layout)
  const options = { stats: false, lruAllocation: false, fullClears: false }
  const frame = {
    ...{ device: fake.device, mapCount: 1 },
    options: { ...options, skipDynamicInvalidation: false },
  }
  const encode = () => {
    const steps = new ComputeRun().begin(fake.device.createCommandEncoder())
    encodeVsmAfterRaster(steps, res, frame)
    steps.end()
  }
  // The first frame asks the pipelines, which compile before the next.
  encode()
  await pipelinesSettled(fake.device)
  encode()
  return fake.dispatches
    .filter(({ buffer }) => buffer === res.clearArgs)
    .map(({ entryPoint, offset }) => [entryPoint, offset])
}

test('the merge reads the first set of the clears’ arguments, the build the set the selection counts its pages in', async () => {
  // The selection counts the build's pages at `VSM_EDGE_ARGS_WORD + 1` (the first test): its groups' y.
  assert.deepEqual(await afterRaster(false), [
    ['vsmMergePages', 0],
    ['vsmEdgeBuild', 4 * VSM_EDGE_ARGS_WORD],
  ])
  assert.deepEqual(await afterRaster(true), [['vsmMergePages', 0]], 'classic maps: no bound built')
})
