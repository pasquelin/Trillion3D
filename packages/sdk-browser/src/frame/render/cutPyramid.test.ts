// A view's pyramid (`cutPyramid.ts`, `../../geometry/dag/bornMarks.ts`) stands, and its mark lands,
// at the submit of the encoder that built it alone: an image that built its pyramid and was dropped
// (`objectShadowTableAwaited`) leaves both as they stood, though the next image, which built none
// (`encodeEmptySurfaces`), is submitted; an encoder that rebuilt it and was dropped, or made stale
// by a later build (`resetHistory`), moves nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { follows, type Marked } from '../../geometry/dag/bornMarks.ts'
import { commitSubmitted, dropSubmitted } from '../../gpu/core/frameRetire.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { notePyramidBuilt } from './cutPyramid.ts'
import { pyramidSources } from './pyramidSources.ts'

/** A runtime with a Hi-Z pyramid in place, its cut's kept poses `kept`. */
function runtime(kept: Marked) {
  const run = { gate: { temporalRevision: 0 }, frame: 0, gpuSelection: { poses: { kept } } }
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
const encoder = () => ({ copyBufferToBuffer() {} }) as unknown as GPUCommandEncoder

installGpuGlobals()

test('an image dropped after building its pyramid leaves it standing for nothing, the next submitted', () => {
  const kept: Marked = { marks: [], count: 4 }
  const { rt } = runtime(kept)
  const first = encoder()
  notePyramidBuilt(rt, first, cam, true)
  commitSubmitted(first)
  const source = pyramidSources.get(rt.gpu)!,
    { born } = source
  const state = () => [born.bornFirst, follows(kept, born), source.drawn]
  assert.deepEqual(state(), [4, true, true], 'drawn at four placements')
  kept.count = 8
  // Image 1 builds its pyramid at eight placements, then is dropped (`objectShadowTableAwaited`).
  const dropped = encoder()
  notePyramidBuilt(rt, dropped, cam, true)
  dropSubmitted(dropped)
  // Image 2 builds none (`encodeEmptySurfaces`) and is submitted.
  commitSubmitted(encoder())
  assert.deepEqual(state(), [4, true, false], 'its matrix is image 1’s: no pyramid stands')
  assert.equal(kept.marks.length, 1, 'the dropped image’s pending mark gone with it')
})

test('a rebuild dropped, or made stale by a later build, leaves the landed mark', () => {
  const kept: Marked = { marks: [], count: 4 }
  const { rt } = runtime(kept)
  const first = encoder()
  notePyramidBuilt(rt, first, cam, true)
  commitSubmitted(first)
  const { born } = pyramidSources.get(rt.gpu)!
  const state = () => [born.bornFirst, follows(kept, born)]
  assert.deepEqual(state(), [4, true], 'landed at four placements')
  // A second encoder rebuilds the pyramid at six placements, then is dropped.
  kept.count = 6
  const dropped = encoder()
  notePyramidBuilt(rt, dropped, cam, true)
  dropSubmitted(dropped)
  assert.deepEqual(state(), [4, true], 'the dropped encoder lands nothing')
  // A third rebuilds at eight, a fourth at ten (`resetHistory`), then the third is submitted.
  kept.count = 8
  const stale = encoder()
  notePyramidBuilt(rt, stale, cam, true)
  kept.count = 10
  const latest = encoder()
  notePyramidBuilt(rt, latest, cam, true)
  commitSubmitted(stale)
  assert.deepEqual(state(), [4, true], 'the stale encoder lands nothing')
  commitSubmitted(latest)
  assert.deepEqual(state(), [10, true], 'the latest build lands its own')
})
