// The test of a water against the frustum of an image: its box at rest grown by what its waves move, a hidden surface never seen, one
// without a box always.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  onlyWaterFar,
  onlyWaterUnseen,
  surfaceInView,
  waterShown,
  waterRect,
  waterRectShare,
  waterTileRect,
} from './waterShown.ts'
import { prepareBlend } from '../../frame/render/encodeBlend.ts'
import { sheet, wavesAt } from './caustics/plan.fixture.ts'
import type { WaterItem } from './waterWaves.ts'
import { frustumPlanesFromMatrix } from '../../../../math/src/geometry/frustum/frustum.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createWorldBatches } from '../../session/world/batches.ts'
import { createWorldRanks } from '../../session/world/ranks.ts'
import { cutOf, entry, wear } from '../../session/world/batches.fixture.ts'
import { setRowCell } from '../../geometry/partition/rowCells.ts'
import { createPlacementRows, type PlacementRows } from '../../placement/rows/rows.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'

/** A frustum of one plane that cuts: what lies past `at` along `axis`; the five others keep all. */
function past(axis: number, at: number) {
  const planes = new Float64Array(24)
  for (let p = 3; p < 24; p += 4) planes[p] = 1
  planes[axis] = 1
  planes[3] = -at
  return planes
}
const BOX = [0, 2, 0, 10, 2, 10]

test('waves reach the image before the water at rest does', () => {
  const waves = wavesAt(2, 0.4),
    still = sheet(BOX, null),
    waved = sheet(BOX, waves)
  assert.ok(surfaceInView(still, past(1, 1.9)))
  assert.ok(!surfaceInView(still, past(1, 2.1)))
  assert.ok(surfaceInView(waved, past(1, 2 + waves.crest - 0.01)), 'their crest')
  assert.ok(!surfaceInView(waved, past(1, 2 + waves.crest + 0.01)))
  assert.ok(!surfaceInView(still, past(0, 10.01)))
  assert.ok(surfaceInView(waved, past(0, 10.01)), 'pushed aside')
})

test('a surface without a box is in every image; a hidden one in none', () => {
  const waved = sheet(BOX, wavesAt(2))
  assert.ok(surfaceInView({ ...waved, bounds: undefined } as WaterItem, past(1, 1e9)))
  assert.ok(!surfaceInView({ ...waved, hidden: true } as WaterItem, past(1, 0)))
})

test('a surface moved by more than its waves, past any box known of it, is in every image', () => {
  const still = sheet(BOX, null),
    far = past(1, 1e9),
    node = (fields: object) =>
      ({ ...still, drawSource: { node: { waves: null, ...fields } } }) as unknown as WaterItem
  assert.ok(!surfaceInView(still, far))
  assert.ok(surfaceInView(node({ skeleton: {} }), far), 'bones')
  assert.ok(surfaceInView(node({ morphTargetInfluences: [1] }), far), 'a morph')
  assert.ok(surfaceInView(node({ softSource: {} }), far), 'a soft body')
  assert.ok(!surfaceInView(node({ morphTargetInfluences: [] }), far))
  const rewritten = { ...still, drawSource: { ...still.drawSource, dynamic: true } } as WaterItem
  assert.ok(surfaceInView(rewritten, far), 'vertices the page rewrites')
  const offset = { graph: { outputs: { worldPositionOffset: 1 } } }
  assert.ok(surfaceInView({ ...still, surface: offset } as unknown as WaterItem, far), 'an offset')
})

/** A session that draws `blendGpu` under a flat view one unit wide each side of its middle, 640 by 480 pixels, that `BOX` starts
 *  `at` units right of. */
function viewOf(at: number, waterItems: object[], blendGpu = waterItems) {
  const viewProjection = Float64Array.of(1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0, 0, at, 0, 0.5, 1),
    planes = new Float64Array(24),
    retiredItems = blendGpu.filter((item) => 'retired' in item).length
  frustumPlanesFromMatrix(planes, viewProjection)
  return {
    context: {},
    blendState: { blendGpu, waterItems, retiredItems },
    gpu: { targetSize: [640, 480] },
    run: { gate: { cam: { planes, viewProjection } } },
  } as unknown as WebgpuPagesRuntime
}

test('a pane beside a water its material change retired is still drawn: the water alone is unseen', () => {
  const under = sheet(BOX, null),
    pane = {},
    gone = { ...under, retired: true },
    unseen = (blendGpu: object[], waterItems: object[]) =>
      onlyWaterUnseen(viewOf(50, waterItems, blendGpu))
  assert.ok(unseen([under], [under]))
  assert.ok(unseen([gone, under], [gone, under]), 'its generation before is no other')
  assert.ok(!unseen([under, pane], [under]))
  assert.ok(!unseen([gone, under, pane], [gone, under]), 'the pane is drawn')
})

test('a surface the jitter alone brings in is in the image: half a pixel past the edge, no farther', () => {
  // The edge of the image lies at 1 and a pixel of it is 1/320 wide.
  const at = (past: number) => waterShown(viewOf(1 + past / 320, [sheet(BOX, null)]))
  assert.ok(at(0))
  assert.ok(at(0.49))
  assert.ok(!at(0.51))
})

test('the transparents are prepared for a pane beside the water out of view, for none where the water is all there is', () => {
  /** Whether the image went on to prepare `blendGpu`: past its own question, it reads the table of the transparents. */
  const prepares = (blendGpu: object[], water: object[], skyOnly = false) => {
    const reached = new Error('the table')
    const rt = viewOf(50, water, blendGpu)
    Object.assign(rt.gpu, { hdrView: {}, depthView: {}, zeroUv: {} })
    const vis = ['blendBindGroupLayout', 'blendPipelines', 'textures', 'mapsSampler'],
      vertices = ['concatPos', 'concatUv', 'concatNrm']
    Object.assign(rt, {
      vis: Object.fromEntries([...vis, ...vertices].map((name) => [name, {}])),
      timing: {},
    })
    for (const buffer of ['itemBuffer', 'viewBuffer', 'argsBuffer', 'expandedBuffer'])
      Object.assign(rt.blendState, { [buffer]: {} })
    Object.defineProperty(rt.blendState, 'table', {
      get() {
        throw reached
      },
    })
    try {
      assert.equal(prepareBlend(rt, {} as GPUCommandEncoder, rt.run.gate.cam, skyOnly), false)
    } catch (error) {
      assert.equal(error, reached)
      return true
    }
    assert.equal(rt.run.blendFrustumRejected, blendGpu.length, 'counted as turned away')
    return false
  }
  const water = sheet(BOX, null)
  assert.ok(prepares([water, {}], [water]), 'a pane has it drawn')
  assert.ok(!prepares([water], [water]))
  assert.ok(prepares([water], [water], true), 'a face of the sky sees from another place')
})

test('a water is far past the margin alone, and never while it is hidden where it would show', () => {
  // The edge of the image lies at 1 and a pixel of it is 1/320 wide.
  const far = (pixels: number, items: object[] = [sheet(BOX, null)], blendGpu = items) =>
    onlyWaterFar(viewOf(1 + pixels / 320, items, blendGpu), 100)
  assert.ok(!far(99))
  assert.ok(far(101))
  assert.ok(!far(101, [sheet(BOX, null)], [sheet(BOX, null), {}]), 'a pane')
  const hidden = { ...sheet(BOX, null), hidden: true }
  assert.ok(onlyWaterUnseen(viewOf(0, [hidden])))
  assert.ok(!far(0, [hidden]), 'it may show at the next image')
})

/** The water of row `index` of `rows`, `BOX` moved `x` units right. */
const rowWater = (rows: PlacementRows, index: number, x = 0) =>
  ({
    ...sheet([x, 0, 0, x + 10, 2, 10], null),
    drawSource: undefined,
    placement: { rows, index },
  }) as unknown as WaterItem

/** A world's one batch of a water, in view on its first row, and a second one of it 100 units right, out of view, the first one still
 *  there: the batch's rows, their items, and what takes the first off its row. */
function twoWaters() {
  const batches = createWorldBatches(() => {}, wear, createWorldRanks()),
    [near, away] = [{} as Mesh, {} as Mesh],
    cut = cutOf('water')
  batches.seat(near, cut, entry)
  batches.reopen()
  batches.seat(away, cut, entry)
  batches.growHeld(() => {}, { growsInPlace: () => true, growPlacements() {} })
  const rowOf = (mesh: Mesh) => batches.seats.get(mesh)!.row,
    rows = batches.seats.get(near)!.batch.rows!,
    row = rowOf(near)
  rows.live[row] = rows.live[rowOf(away)] = 1
  const items = [rowWater(rows, row), rowWater(rows, rowOf(away), 100)]
  return { batches, cut, rows, row, items, remove: () => batches.unseat(near) }
}

test('a water in view removed as a far one of its batch is added leaves the light volume at rest', () => {
  const { batches, cut, rows, row, items, remove } = twoWaters(),
    far = (blendGpu: object[] = items) => onlyWaterFar(viewOf(0, items, blendGpu), 100)
  assert.ok(!far(), 'in view')
  rows.live[row] = 0
  assert.ok(!far(), 'hidden by the page, it keeps its row: it may show at the next image')
  remove()
  assert.ok(far(), 'removed')
  assert.ok(!far([...items, {}]), 'a transparent that is not a water keeps it running')
  const back = {} as Mesh
  batches.seat(back, cut, entry)
  assert.equal(batches.seats.get(back)!.row, row, 'the row is taken again')
  assert.ok(!far(), 'a water back on the row, before its first image')
  rows.live[row] = 1
  assert.ok(!far(), 'and shown')
})

test('each view judges the waters left by its own camera', () => {
  const { items, remove } = twoWaters()
  remove()
  assert.ok(onlyWaterFar(viewOf(0, items), 100))
  assert.ok(!onlyWaterFar(viewOf(-100, items), 100), 'a view that holds the far one')
})

test('a hidden row a cell holds is judged where it would show; once its cell unloads, not at all', () => {
  const rows = { ...createPlacementRows(1, [null]), cells: [] as PlacementRows['cells'] }
  setRowCell(rows, 0, { cell: 0, node: 0, instance: 0, hlod: 0, proxy: false })
  const far = () => onlyWaterFar(viewOf(0, [rowWater(rows, 0)]), 100)
  assert.ok(!far())
  setRowCell(rows, 0, undefined)
  assert.ok(far())
})

test('the waters share the image by the rectangles about their boxes, a hidden one by none and one without a box by the whole of it', () => {
  // Half the image high; from its middle to its right edge, then half of that past the edge.
  const pool = sheet([0, -5, 0, 1, 5, 1], null),
    half = sheet([-1, -5, 0, 0, 5, 1], null)
  assert.equal(waterRectShare(viewOf(0, [pool])), 1 / 4)
  assert.equal(waterRectShare(viewOf(0.5, [pool])), 1 / 8)
  assert.equal(waterRectShare(viewOf(3, [pool])), 0)
  assert.equal(waterRectShare(viewOf(0, [pool, half])), 1 / 2)
  assert.equal(waterRectShare(viewOf(0, [pool, { ...half, hidden: true }])), 1 / 4)
  assert.equal(waterRectShare(viewOf(0, [{ ...pool, bounds: undefined }])), 1)
})

test('the tiles that may hold water are those of the rectangle about the waters drawn, a pixel about it', () => {
  // From the middle of the image to its right edge, a quarter of its height from each side: pixels 320 to 640, 120 to 360.
  const pool = sheet([0, -5, 0, 1, 5, 1], null)
  assert.deepEqual([...waterTileRect(viewOf(0, [pool]))], [39, 14, 80, 46])
  assert.deepEqual([...waterTileRect(viewOf(0, [{ ...pool, bounds: undefined }]))], [0, 0, 80, 60])
  const [x, y, endX, endY] = waterTileRect(viewOf(0, [{ ...pool, hidden: true }]))
  assert.ok(endX! <= x! && endY! <= y!, 'none')
})

/** `viewOf` under an eye at the origin that looks down the depth, half a side seen at each unit of it. */
function eyed(waterItems: object[]) {
  const rt = viewOf(0, waterItems)
  rt.run.gate.cam.viewProjection.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0])
  return rt
}

test('a water behind the eye or aside of the view takes nothing from the one it shows', () => {
  const pool = sheet([-1, -1, -5, 1, 1, -4], null),
    behind = sheet([-1, -1, 4, 1, 1, 5], null),
    // About the eye's own depth: a corner before it, a corner behind.
    aside = sheet([40, -1, -1, 41, 1, 1], null),
    far = sheet([40, -1, -5, 41, 1, -4], null)
  const share = waterRectShare(eyed([pool])),
    tiles = [...waterTileRect(eyed([pool]))],
    rect = [...waterRect(new Float64Array(4), eyed([pool]), 8)]
  assert.ok(share < 0.1)
  for (const [name, other] of Object.entries({ behind, aside, far })) {
    const rt = eyed([pool, other])
    assert.equal(waterRectShare(rt), share, name)
    assert.deepEqual([...waterTileRect(rt)], tiles, name)
    assert.deepEqual([...waterRect(new Float64Array(4), rt, 8)], rect, name)
  }
})

test('the rectangle the next images read reaches the edge a water past it may come in by', () => {
  // Its left side lies 80 pixels past the right edge of the image, 640 pixels wide.
  const pool = sheet([-1, -1, -5, 1, 1, -4], null),
    near = sheet([5, -1, -4, 6, 1, -4], null)
  const right = (margin: number) => waterRect(new Float64Array(4), eyed([pool, near]), margin)[2]
  assert.equal(right(100), 640)
  assert.equal(right(40), right(8))
  assert.ok(right(40)! < 640)
})
