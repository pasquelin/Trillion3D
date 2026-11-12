// Top-down pruning drops no cluster the cut would have taken, on the GPU. The leaf error floor
// the manifest carries (`packCullingNodes`) and `floorPrunes` projects in WGSL is a lower bound of
// the projected error of the whole part: an overestimated one silently drops geometry. The oracle
// works in f64 on the packed values, the kernel in f32: that gap is what this measures.
//
// Three cuts on an eight-level pyramid under five poses: the WGSL kernel, the same kernel with its
// floor turned off (`CULL_MIN_LOD_OFF`, the `cutMinLodCulling` switch) — the cut the floor must
// leave whole —, and the kernel's Node oracle. Same drawn pages, same triangle totals, the same
// requests at priorities within f32 rounding of the oracle's, page for page; and every pose
// prunes, or the proof would cover nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import { fromF32Bits } from '../../../packages/math/src/float/bits.ts'
import { CULL_MIN_LOD_OFF } from '../../../packages/sdk-browser/src/geometry/dag/shader/viewsWgsl.ts'
import { descenteComptee } from '../../../packages/sdk-browser/src/geometry/dag/cut/cutFrontier.fixture.ts'
import {
  scenePages,
  sceneRoots,
} from '../../../packages/sdk-browser/src/geometry/dag/cut/cutFrontierScene.fixture.ts'
import { evaluateDagSelectionKernel } from '../../../packages/sdk-browser/src/geometry/dag/oracle/oracle.fixture.ts'
import { runSelectionKernel } from './selectionKernel.ts'
import { posedSelection } from './selectionCase.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'

const VIEWPORT: [number, number] = [1280, 720]

/** Each request as its page and its priority word, by page: the GPU asks in its threads' order. */
const byPage = (pages: readonly number[], priorities: readonly number[]) =>
  pages.map((page, s) => [page, priorities[s]]).sort((a, b) => a[0] - b[0])

/** The priority a request's word holds (`requestPriority`): its float's bits below the category. */
const priorityOf = (word: number) => fromF32Bits(((word & 0x3fffffff) << 2) >>> 0)

/** The priority word of each page the oracle's requests name: its request's. */
const pagePriorities = ({ counts, priorities }: { counts: number[]; priorities: number[] }) =>
  counts.flatMap((count, rank) => Array<number>(count).fill(priorities[rank]))

/**
 * Name, camera x and z, threshold, and the depths the pyramid is placed at. One depth keeps one
 * level, hence one priority: placed far apart, the copies resolve to different levels and the
 * priority sequence has several steps to compare.
 */
const POSES: Array<[string, number, number, number, number[]]> = [
  ['head-on, 1 px', 0, 16, 1, [0]],
  ['head-on, 4 px', 0, 16, 4, [0]],
  ['oblique, 1 px', 9, 14, 1, [0]],
  ['from afar, 0.25 px', 0, 60, 0.25, [0]],
  ['four depths, 1 px', 0, 16, 1, [0, 12, 30, 70]],
]

test('the GPU cut agrees with its oracle and with itself unpruned while every pose prunes', async () => {
  const pages = scenePages(4096, 8)
  const camera = G.perspectiveCamera(55, VIEWPORT[0] / VIEWPORT[1], 0.1, 200)
  const cases = POSES.map(([name, x, z, threshold, depths]) => {
    const worlds = depths.map((depth) => new Matrix4().makeTranslation(0, 0, -depth))
    const roots = sceneRoots(pages, worlds)
    const { packed, uniforms } = posedSelection(camera, [x, z, threshold], VIEWPORT, roots)
    return {
      name,
      packed,
      uniforms,
      pruned: descenteComptee(packed, uniforms, true).plancherCoupe,
      oracle: evaluateDagSelectionKernel(packed, uniforms, []),
    }
  })
  // Each pose cut again with the floor off: what the cut takes unpruned, the reference.
  const unpruned = cases.map(({ name, packed, uniforms }) => ({
    name: `${name}, no floor`,
    packed,
    uniforms: { ...uniforms, cullOff: CULL_MIN_LOD_OFF },
  }))
  const { adapter, readings } = await runSelectionKernel([...cases, ...unpruned])
  const rows = cases.map((c, k) => ({
    ...c,
    gpu: readings[k],
    unpruned: readings[cases.length + k],
  }))
  console.log(
    JSON.stringify({
      adapter,
      pages: pages.length,
      rows: rows.map(({ name, pruned, unpruned, gpu }) => ({
        name,
        pruned,
        unpruned: unpruned.drawn.length,
        gpu: gpu.drawn.length,
        prioritySteps: new Set(gpu.priorities).size,
      })),
    }),
  )
  // On a constant sequence, equal priorities would say nothing.
  assert.ok(
    rows.some(({ gpu }) => new Set(gpu.priorities).size > 1),
    'no pose carries more than one priority step',
  )
  for (const { name, pruned, unpruned, oracle, gpu } of rows) {
    assert.ok(pruned > 0, `${name}: no subtree pruned`)
    assert.deepEqual(gpu.drawn, oracle.drawablePageIds, `${name}: GPU and oracle diverge`)
    assert.deepEqual(gpu.drawn, unpruned.drawn, `${name}: the floor drops from the cut`)
    assert.ok(gpu.selectedTriangles > 0, `${name}: no triangle counted`)
    assert.equal(gpu.selectedTriangles, oracle.selectedTriangles, `${name}: totals diverge`)
    // Each request's priority decides which page the host uploads first: the same pages asked, each
    // at its oracle's priority but for the f32 rounding of the kernel's edge scales.
    const asked = byPage(gpu.requests, gpu.priorities),
      expected = byPage(oracle.pageIds, pagePriorities(oracle.requests))
    const pagesOf = (list: number[][]) => list.map(([page]) => page)
    assert.deepEqual(pagesOf(asked), pagesOf(expected), `${name}: requests diverge`)
    // The same word is the same priority, whatever it decodes to; two words apart, their floats.
    const worst = Math.max(
      0,
      maxOf(
        asked.map(([, word], k) =>
          word === expected[k][1] ? 0 : Math.abs(priorityOf(word) / priorityOf(expected[k][1]) - 1),
        ),
      ),
    )
    assert.ok(worst < 1e-5, `${name}: a priority ${worst} off its oracle's, outside f32 rounding`)
  }
})
