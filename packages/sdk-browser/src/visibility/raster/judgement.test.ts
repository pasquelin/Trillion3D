// The cut writes each cutout cluster's depth bucket wherever the `depthBucketing` option is on, on a
// scene of plain triangles as on one with voxels: the reference orders its cutout clusters wherever its
// record holds the bucket, which the engine's tag always does. Defect this test catches: the order gated
// on a voxel class among the resident clusters', a scene without one drawing its cutouts unordered.
// The edge a cluster goes to the hardware raster at is `hardwareRasterEdgePixels` held to the widest box
// the software raster's triangle setup keeps, 64 pixels (`softwareEdgePixels`, which the shadow views read
// too). Defect this test catches: the setting read as written, a page's 100 sending clusters of
// triangles up to 100 pixels wide to the software raster, which drew none of their pixels past the 64th.
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeRasterJudgement } from './judgement.ts'
import { MAX_SPAN, softwareEdgePixels } from './contract.ts'
import { createPresentClasses, noteClass } from '../../gpu/core/presentClasses.ts'
import { createSelectionUniforms } from '../../gpu/core/selection.ts'
import { CLASS_FEATURE } from '../shader/classWords.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

/** A runtime whose resident clusters wear the classes `keys`, nothing displaced, its options `context`. */
function runtime(context: object, keys: number[]) {
  const presentClasses = createPresentClasses()
  for (const key of keys) noteClass(presentClasses, key, 1)
  return {
    context,
    vis: { presentClasses, materialTable: { displaced: { count: 0 } } },
  } as unknown as WebgpuPagesRuntime
}
const cam = { projection: new Float64Array(16).fill(1) } as unknown as EngineCamera

/** The buckets' span the judgement writes for `rt`, absent while the buckets are off. */
function bucketsOf(rt: WebgpuPagesRuntime) {
  const uniforms = createSelectionUniforms()
  writeRasterJudgement(rt, cam, 720, uniforms)
  return uniforms.raster?.buckets
}

test('the cutout clusters are ordered by depth bucket on a scene without voxels, by the option alone', () => {
  for (const keys of [[], [0], [CLASS_FEATURE.VOXEL]]) {
    assert.deepEqual(
      bucketsOf(runtime({}, keys)),
      { minZ: 10, maxZ: 1000 },
      `classes ${JSON.stringify(keys)}: the buckets span the default depths`,
    )
    assert.equal(
      bucketsOf(runtime({ depthBucketing: false }, keys)),
      undefined,
      `classes ${JSON.stringify(keys)}: the option off leaves them unordered`,
    )
  }
  assert.deepEqual(bucketsOf(runtime({ depthBucketsMinZ: 2, depthBucketsMaxZ: 50 }, [])), {
    minZ: 2,
    maxZ: 50,
  })
})

/** The edge the judgement writes for a setting of `pixels`: the view's pixels per unit at depth one
 *  (half the projection's vertical scale, one here, times 720) over the edge in pixels. */
function hardwareEdgeAt(pixels: number) {
  const uniforms = createSelectionUniforms()
  writeRasterJudgement(runtime({ hardwareRasterEdgePixels: pixels }, []), cam, 720, uniforms)
  return uniforms.raster!.hardwareEdge
}

test('a cluster whose edge projects 64 pixels or more goes to the hardware raster, whatever the setting says above', () => {
  const widest = MAX_SPAN + 1
  assert.equal(widest, 64, 'the triangle setup keeps a box of 64 pixels')
  for (const pixels of [16, 32, 64]) {
    assert.equal(hardwareEdgeAt(pixels), 360 / pixels, `${pixels} pixels: the setting as written`)
    assert.equal(softwareEdgePixels({ context: { hardwareRasterEdgePixels: pixels } }), pixels)
  }
  for (const pixels of [64.5, 100, 1e6]) {
    assert.equal(hardwareEdgeAt(pixels), 360 / widest, `${pixels} pixels: drawn as 64`)
    assert.equal(softwareEdgePixels({ context: { hardwareRasterEdgePixels: pixels } }), widest)
  }
})
