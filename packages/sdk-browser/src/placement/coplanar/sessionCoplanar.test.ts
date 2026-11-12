// The session's coplanar layers over the roots it holds (`sessionCoplanar.ts`): a line reaches over the deepest layer the
// compiler stacked a primitive's own surfaces to — a decal compiled onto a face, which the detector lays out none of —, as
// over the placed objects' layers, and its record is written again.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { LINE_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { flushCoplanarLayers } from './sessionCoplanar.ts'

test('a line reaches over the layer the compiler stacked a decal to on a face, its record written again', () => {
  const world = { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }
  // A compiled wall, placed twice, whose decal the compiler stacked two layers up; then a line.
  const wall = [{ depthLayer: 0 }, { depthLayer: 2 }]
  const roots = [
    { world, pages: wall },
    { world, pages: wall },
    { world, pages: [{ depthLayer: LINE_DEPTH_LAYER }], runtime: true },
  ]
  const marked: number[] = []
  const rt = {
    layout: {
      selectionRoots: roots,
      clusters: { placementInfo: { mark: (rank: number) => marked.push(rank) } },
    },
    vis: { drawLayerSlots: 3 },
  } as unknown as WebgpuPagesRuntime
  flushCoplanarLayers(rt, {} as GPUDevice)
  const { layers } = rt.vis.coplanar!
  assert.equal(layers.layerOf(2), 2, 'the line on the decal’s layer')
  assert.ok(layers.layerOf(2) + LINE_DEPTH_LAYER > 2, 'its own step over the decal')
  assert.ok(marked.includes(2), 'its record written again')
  assert.deepEqual([layers.layerOf(0), layers.layerOf(1)], [0, 0], 'the walls laid out by none')
})
