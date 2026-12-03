// A view's pyramid mark (`cutPyramid.ts`, `../../geometry/dag/bornMarks.ts`) takes, at a submit, the
// mark of the encode that submitted image made — never one an image encoded and dropped took: an
// image encoded at no kept poses leaves the mark as it stood, and so does a second submit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { follows, type Marked } from '../../geometry/dag/bornMarks.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { notePyramidBuilt, notePyramidDrawn } from './cutPyramid.ts'
import { pyramidSources } from './pyramidSources.ts'

/** A runtime with a Hi-Z pyramid in place, its cut's kept poses `kept` — none for an image encoded
 *  without the GPU selection. */
function runtime(kept: Marked) {
  const selection = { poses: { kept } }
  const run = {
    gate: { temporalRevision: 0 },
    frame: 0,
    gpuSelection: selection as typeof selection | undefined,
  }
  const view = {}
  const rt = {
    gpu: { device: { createBuffer: () => ({}) }, targetSize: [4, 4], viewKey: {} },
    vis: { gpuHiz: { pyramidView: () => view, levelTable: {} } },
    run,
    views: { active: {} },
  } as unknown as WebgpuPagesRuntime
  return { rt, run }
}

const cam = {
  viewProjection: new Float64Array(16),
  projection: new Float64Array(16),
  eye: [0, 0, 0],
} as unknown as EngineCamera
const encoder = { copyBufferToBuffer() {} } as unknown as GPUCommandEncoder

installGpuGlobals()

test('an image encoded at no kept poses after one dropped leaves the pyramid’s mark as it stood', () => {
  const kept: Marked = { marks: [], count: 4 }
  const { rt, run } = runtime(kept)
  notePyramidBuilt(rt, encoder, cam, true)
  notePyramidDrawn(rt)
  const born = pyramidSources.get(rt.gpu)!.born
  assert.deepEqual([born.bornFirst, follows(kept, born)], [4, true], 'drawn at four placements')
  kept.count = 8
  // Image 1 encoded at eight placements, then dropped: never submitted.
  notePyramidBuilt(rt, encoder, cam, true)
  // Image 2 encoded without the GPU selection, then submitted.
  run.gpuSelection = undefined
  notePyramidBuilt(rt, encoder, cam, true)
  notePyramidDrawn(rt)
  assert.deepEqual(
    [born.bornFirst, follows(kept, born)],
    [4, true],
    'the dropped encode’s mark never lands',
  )
  notePyramidDrawn(rt)
  assert.deepEqual(
    [born.bornFirst, follows(kept, born)],
    [4, true],
    'a second submit moves nothing',
  )
})

test('a submit lands its encode’s mark once: a second submit leaves it', () => {
  const kept: Marked = { marks: [], count: 4 }
  const { rt } = runtime(kept)
  notePyramidBuilt(rt, encoder, cam, true)
  kept.count = 6
  notePyramidDrawn(rt)
  const born = pyramidSources.get(rt.gpu)!.born
  assert.deepEqual([born.bornFirst, follows(kept, born)], [4, true])
  notePyramidDrawn(rt)
  assert.deepEqual([born.bornFirst, follows(kept, born)], [4, true])
})
