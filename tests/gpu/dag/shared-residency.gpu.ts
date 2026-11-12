// Placements of one primitive read one share's residency, at their share's cluster records
// (`geometry/dag/readiness.ts`, the WGSL `infoOf`), cut on the GPU against the same packing with
// nothing shared — each placement handed a copy of its nodes, so a share of its own, its residency
// the same flags —, a page in seven not resident. A placement that read its packed page in place
// of its share's record would read bits past the share's, none set: it would draw otherwise, and
// keep on its floor the coarse leaves its own share drops.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import { packDagSelection } from '../../../packages/sdk-browser/src/geometry/dag/pack/pack.ts'
import { packed } from '../../../packages/sdk-browser/src/geometry/dag/selection/selectionHelpers.fixture.ts'
import {
  dagFixture,
  frontCamera,
} from '../../../packages/sdk-browser/src/geometry/selection/dag.fixture.ts'
import {
  scenePages,
  sceneRoots,
} from '../../../packages/sdk-browser/src/geometry/dag/cut/cutFrontierScene.fixture.ts'
import { cameraSelectionUniforms } from '../../../packages/sdk-browser/src/gpu/core/selection.ts'
import { engineCamera } from '../../../packages/sdk-browser/src/camera/camera.fixture.ts'
import { packedWorldsToRenderOrigin } from '../../../packages/sdk-browser/src/geometry/dag/pack/pack.fixture.ts'
import { evaluateDagSelectionKernel } from '../../../packages/sdk-browser/src/geometry/dag/oracle/oracle.fixture.ts'
import { ruleResidency } from '../../../packages/sdk-browser/src/geometry/dag/readiness.fixture.ts'
import { CULL_MIN_LOD_OFF } from '../../../packages/sdk-browser/src/geometry/dag/shader/viewsWgsl.ts'
import type { DagRoot } from '../../../packages/sdk-browser/src/geometry/dag/types.ts'
import { runSelectionKernel } from './selectionKernel.ts'
import { posedSelection } from './selectionCase.ts'

const VIEWPORT: [number, number] = [1280, 720]

/** `roots`, each handed a copy of its nodes: a share of its own. */
const ownNodes = (roots: DagRoot[]) =>
  roots.map((one) => ({
    ...one,
    culling: { ...one.culling!, nodes: one.culling!.nodes.slice() },
  }))

/** The flags of `pageCount` packed pages of placements of a page array of `per` pages, the same for
 *  every placement — its pages are the same slots of the pool —: a page of the array in seven is
 *  not resident. */
const poolResidency = (pageCount: number, per: number) =>
  Uint8Array.from({ length: pageCount }, (_, page) => ((page % per) % 7 === 3 ? 0 : 1))

test('fifty placements of one primitive read their share’s residency on the GPU, as each its own would', async () => {
  const [root] = packed(dagFixture()).roots
  const roots: DagRoot[] = Array.from({ length: 50 }, (_, w) => ({
    ...root,
    world: new Matrix4().setPosition((w % 10) * 5 - 25, 0, -Math.floor(w / 10) * 5),
  }))
  const uniforms = cameraSelectionUniforms(engineCamera(frontCamera(30)), 1, VIEWPORT)
  const pack = (of: DagRoot[]) =>
    packedWorldsToRenderOrigin(packDagSelection(of), of, uniforms.cameraWorld)
  const residentOf = (dag: ReturnType<typeof pack>) =>
    poolResidency(dag.pageCount, root.pages.length)
  const cases = [
    { name: 'one share', of: roots },
    { name: 'a share each', of: ownNodes(roots) },
  ].map(({ name, of }) => {
    const dag = pack(of)
    return { name, packed: dag, uniforms, resident: residentOf(dag) }
  })
  assert.deepEqual(
    cases.map((c) => c.packed.shares.length),
    [1, roots.length],
    'one share, then fifty',
  )
  const { adapter, readings } = await runSelectionKernel(cases)
  const model = pack(roots)
  const expected = evaluateDagSelectionKernel(
    model,
    uniforms,
    [],
    ruleResidency(model, residentOf(model)),
  )
  console.log(JSON.stringify({ adapter, drawn: readings.map((r) => r.drawn.length) }))
  assert.ok(readings[0].drawn.length > 0, 'nothing drawn')
  const placements = new Set(readings[0].drawn.map((page) => Math.floor(page / root.pages.length)))
  assert.ok(placements.size > 1, `placements past the first drawn: ${placements.size}`)
  assert.deepEqual(readings[0].drawn, readings[1].drawn, 'one share cuts as a share each')
  assert.deepEqual(
    readings[0].drawn,
    (expected.drawablePageIds ?? []).toSorted((a, b) => a - b),
  )
})

// The floor reads the share's bits too: four placements of an eight-level pyramid under the
// head-on pose the pruning proof drops leaves at (`top-pruning.gpu.ts`), cut with their floor and
// without it (`CULL_MIN_LOD_OFF`). The drawn pages are the same in all four cuts; one share lists
// the candidates a share each does, and both fewer than with no floor — a floor that never closes
// a leaf (`leafClosed`) drops none.
test('a leaf of a placement past its share’s first drops on its floor as its own would', async () => {
  const pages = scenePages(2048, 8)
  const camera = G.perspectiveCamera(55, VIEWPORT[0] / VIEWPORT[1], 0.1, 200)
  const worlds = Array.from({ length: 4 }, (_, w) =>
    new Matrix4().makeTranslation((w % 2) * 6.5 - 3.25, Math.floor(w / 2) * 6.5 - 3.25, 0),
  )
  const floored = [
    { name: 'one share', roots: sceneRoots(pages, worlds) },
    { name: 'a share each', roots: ownNodes(sceneRoots(pages, worlds)) },
  ].map(({ name, roots }) => {
    const { packed, uniforms } = posedSelection(camera, [0, 16, 1], VIEWPORT, roots)
    return { name, packed, uniforms, resident: poolResidency(packed.pageCount, pages.length) }
  })
  assert.deepEqual(
    floored.map((c) => c.packed.shares.length),
    [1, worlds.length],
  )
  const noFloor = floored.map((c) => ({
    ...c,
    name: `${c.name}, no floor`,
    uniforms: { ...c.uniforms, cullOff: CULL_MIN_LOD_OFF },
  }))
  const { adapter, readings } = await runSelectionKernel([...floored, ...noFloor])
  const candidates = readings.map((r) => r.candidates)
  console.log(JSON.stringify({ adapter, candidates, drawn: readings.map((r) => r.drawn.length) }))
  assert.ok(readings[0].drawn.length > 0, 'nothing drawn')
  for (const r of readings.slice(1)) assert.deepEqual(r.drawn, readings[0].drawn, r.name)
  assert.equal(candidates[0], candidates[1], 'one share drops on its floor what a share each does')
  assert.ok(candidates[0] < candidates[2], 'one share: no leaf dropped on its floor')
  assert.ok(candidates[1] < candidates[3], 'a share each: no leaf dropped on its floor')
})
