// Placements of one primitive share their cluster records, and the cut does not see it.
//
// The reference is the same packing with nothing shared: each placement handed a copy of its
// culling nodes, so no two placements have the same shape and every one keeps its own records.
// Both packings must select, draw and count exactly the same pages, pose after pose.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../../scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { packDagSelection } from './pack.ts'
import { cameraSelectionUniforms } from '../../../gpu/core/selection.ts'
import { engineCamera } from '../../../camera/camera.fixture.ts'
import { CLUSTER_WORDS, COLD_WORDS, coldBase } from '../layout.ts'
import {
  bandError,
  dagRecords,
  flagsOf,
  ownerOf,
  trianglesOf,
  worldOf,
} from '../records.fixture.ts'
import { scenePages, sceneRoots } from '../cut/cutFrontierScene.fixture.ts'
import type { DagRoot } from '../types.ts'
import { ruleResidency } from '../readiness.fixture.ts'
import { evaluateDagSelectionKernel } from '../oracle/oracle.fixture.ts'
import { packedWorldsToRenderOrigin } from './pack.fixture.ts'

const pages = scenePages(1024, 6)
const PLACEMENTS = 12

function placedRoots() {
  const roots = sceneRoots(
    pages,
    Array.from({ length: PLACEMENTS }, () => new Matrix4()),
  )
  roots.forEach((root, w) => {
    const world = root.world as unknown as Matrix4
    world.makeRotationY(w * 0.4)
    world.setPosition((w % 4) * 5 - 7.5, Math.floor(w / 4) * 4 - 4, -w * 0.5)
  })
  return roots
}
const unshared = (roots: DagRoot[]) =>
  roots.map((root) => ({
    ...root,
    culling: { ...root.culling!, nodes: root.culling!.nodes.slice() },
  }))

test('twelve placements of one primitive store its records once', () => {
  const packed = packDagSelection(placedRoots())
  assert.equal(packed.pageCount, PLACEMENTS * pages.length)
  assert.equal(packed.recordCount, pages.length)
  assert.equal(packed.clusters.length, pages.length * CLUSTER_WORDS)
  const alone = packDagSelection(unshared(placedRoots()))
  assert.equal(alone.recordCount, PLACEMENTS * pages.length)
  // Hot records shrink by the placement count; the cold buffer keeps no word per page.
  assert.equal(alone.clusters.byteLength / packed.clusters.byteLength, PLACEMENTS)
  const words = coldBase(packed.pageCount) + pages.length * COLD_WORDS
  assert.equal(packed.coldWords.length, words)
})

test('a placement reads its share’s records and cluster records: a page array on a node array', () => {
  // The same pages on the same nodes are one share; on a copy of the nodes, each its own — its
  // records written for its nodes, its residency held apart (`../readiness.ts`).
  for (const [roots, count] of [
    [placedRoots(), 1],
    [unshared(placedRoots()), PLACEMENTS],
  ] as const) {
    const packed = packDagSelection(roots)
    const at = (w: number, shift: ArrayLike<number>) =>
      (packed.cutLinks[w].pageBase + shift[w]) >>> 0
    const records = new Set(packed.shares.map((w) => at(w, packed.recordShift))),
      infos = new Set(packed.shares.map((w) => at(w, packed.infoShift)))
    assert.deepEqual([packed.shares.length, records.size, infos.size], [count, count, count])
    for (let w = 0; w < PLACEMENTS; w++) {
      assert.ok(records.has(at(w, packed.recordShift)), `placement ${w}: its share's records`)
      assert.ok(infos.has(at(w, packed.infoShift)), `placement ${w}: its share's residency`)
    }
  }
})

test('every page decodes the same record, owner and placement shared or not', () => {
  const shared = dagRecords(packDagSelection(placedRoots())),
    alone = dagRecords(packDagSelection(unshared(placedRoots())))
  // The owner within its primitive's nodes: shared ones lie once, copies each at their own place.
  const local = (r: typeof shared, i: number) => ownerOf(r, i) - r.rootBases[worldOf(r, i)]
  for (let i = 0; i < PLACEMENTS * pages.length; i++) {
    assert.equal(local(shared, i), local(alone, i))
    assert.equal(flagsOf(shared, i), flagsOf(alone, i))
    assert.equal(trianglesOf(shared, i), trianglesOf(alone, i))
  }
})

test('shared records select, draw and count exactly what unshared ones do', () => {
  const roots = placedRoots(),
    shared = packDagSelection(roots),
    alone = packDagSelection(unshared(roots))
  const cam = G.perspectiveCamera(55, 16 / 9, 0.1, 200)
  // A page of the primitive in or out of the pool for every placement alike: its placements read
  // the same slots, and the shared packing holds their residency once (`../readiness.ts`).
  const resident = Uint32Array.from({ length: shared.pageCount }, (_, i) =>
    (i % pages.length) % 7 === 3 ? 0 : 1,
  )
  let kept = 0
  for (const [x, z] of [
    [0, 18],
    [9, 12],
    [-4, 40],
    [2, 3],
  ])
    for (const threshold of [0.5, 2, 8]) {
      cam.position.set(x, 1, z)
      cam.lookAt(0, 0, 0)
      cam.updateMatrixWorld()
      const uniforms = cameraSelectionUniforms(engineCamera(cam), threshold, [1280, 720])
      packedWorldsToRenderOrigin(shared, roots, uniforms.cameraWorld)
      packedWorldsToRenderOrigin(alone, roots, uniforms.cameraWorld)
      for (const mask of [undefined, resident]) {
        const a = evaluateDagSelectionKernel(
            shared,
            uniforms,
            [],
            mask && ruleResidency(shared, mask),
          ),
          b = evaluateDagSelectionKernel(alone, uniforms, [], mask && ruleResidency(alone, mask))
        assert.deepEqual(a, b, `(${x}, ${z}) at ${threshold} px`)
        kept += a.pageIds.length
      }
    }
  assert.ok(kept > 0, 'no page kept: the proof covers nothing')
})

test('a placement whose pages differ keeps its own records', () => {
  const roots = placedRoots()
  const changed = pages.map((page) => ({ ...page }))
  changed[0] = { ...changed[0], lodError: (changed[0].lodError ?? 0) + 1 }
  roots[5] = { ...roots[5], pages: changed as DagRoot['pages'] }
  const packed = packDagSelection(roots)
  assert.equal(packed.recordCount, 2 * pages.length)
  const records = dagRecords(packed)
  assert.equal(bandError(records, 5 * pages.length, 0), Math.fround(changed[0].lodError!))
  assert.equal(bandError(records, 4 * pages.length, 0), Math.fround(pages[0].lodError ?? 0))
})
