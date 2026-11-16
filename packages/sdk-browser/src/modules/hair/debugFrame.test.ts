// The hair debug views' record of an image (`frameOf`) names nothing an image before drew with: the
// nodes, the boxes' buffers, the volume, its view block and the depth are let go at each image and
// written again by the one that draws them, where the record held them while the views stayed open.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { frameOf } from './debugView.ts'
import type { HairViewGpu } from './viewGpu.ts'

test("an image's debug record names nothing of the image before", () => {
  const state = {} as Parameters<typeof frameOf>[0]
  const rt = { gpu: { displaySize: [4, 4] } } as unknown as WebgpuPagesRuntime
  const image = () =>
    frameOf(state, rt, {} as GPUCommandEncoder, {} as HairViewGpu, {} as GPUTextureView)
  const drawn = image()
  drawn.nodes.nodes = drawn.macro.aabb = drawn.frusta.viewInfos = {} as GPUBuffer
  drawn.voxels.set = {} as typeof drawn.voxels.set
  drawn.voxels.viewBuffer = {} as GPUBuffer
  drawn.voxels.depth = {} as GPUTextureView
  const next = image()
  assert.equal(next, drawn, 'one record, written in place')
  assert.deepEqual(
    [
      next.nodes.nodes,
      next.macro.aabb,
      next.frusta.viewInfos,
      next.voxels.set,
      next.voxels.viewBuffer,
      next.voxels.depth,
    ],
    [undefined, undefined, undefined, undefined, undefined, undefined],
  )
})
