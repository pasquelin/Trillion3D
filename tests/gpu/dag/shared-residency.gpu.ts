// Placements of one primitive read one share's residency, at their share's cluster records
// (`geometry/dag/readiness.ts`, the WGSL `infoOf`): fifty placements of a grouped primitive, a page
// in seven not resident, cut on the GPU. The drawn pages are the CPU model's, and those of the same
// packing with nothing shared — each placement handed a copy of its nodes, so a share of its own,
// its residency the same flags. A placement that read its packed page in place of its share's
// record would read bits past the share's — none set — and draw otherwise.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import { packDagSelection } from '../../../packages/sdk-browser/src/geometry/dag/pack/pack.ts'
import { packed } from '../../../packages/sdk-browser/src/geometry/dag/selection/selectionHelpers.fixture.ts'
import {
  dagFixture,
  frontCamera,
} from '../../../packages/sdk-browser/src/geometry/selection/dag.fixture.ts'
import { cameraSelectionUniforms } from '../../../packages/sdk-browser/src/gpu/core/selection.ts'
import { engineCamera } from '../../../packages/sdk-browser/src/camera/camera.fixture.ts'
import { packedWorldsToRenderOrigin } from '../../../packages/sdk-browser/src/geometry/dag/pack/pack.fixture.ts'
import { evaluateDagSelectionKernel } from '../../../packages/sdk-browser/src/geometry/dag/oracle/oracle.fixture.ts'
import { ruleResidency } from '../../../packages/sdk-browser/src/geometry/dag/readiness.fixture.ts'
import type { DagRoot } from '../../../packages/sdk-browser/src/geometry/dag/types.ts'
import { runSelectionKernel } from './selectionKernel.ts'

test('fifty placements of one primitive read their share’s residency on the GPU, as each its own would', async () => {
  const [root] = packed(dagFixture()).roots
  const roots: DagRoot[] = Array.from({ length: 50 }, (_, w) => ({
    ...root,
    world: new Matrix4().setPosition((w % 10) * 5 - 25, 0, -Math.floor(w / 10) * 5),
  }))
  const alone = roots.map((one) => ({
    ...one,
    culling: { ...one.culling!, nodes: one.culling!.nodes.slice() },
  }))
  const uniforms = cameraSelectionUniforms(engineCamera(frontCamera(30)), 1, [1280, 720])
  const pack = (of: DagRoot[]) =>
    packedWorldsToRenderOrigin(packDagSelection(of), of, uniforms.cameraWorld)
  // The same flags for every placement — its pages are the same slots of the pool —: a page of the
  // array in seven is not resident.
  const residentOf = (dag: ReturnType<typeof pack>) =>
    Uint8Array.from({ length: dag.pageCount }, (_, page) =>
      (page % root.pages.length) % 7 === 3 ? 0 : 1,
    )
  const cases = [
    { name: 'one share', of: roots },
    { name: 'a share each', of: alone },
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
