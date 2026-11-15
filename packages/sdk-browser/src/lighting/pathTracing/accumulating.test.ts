// A path-traced view is drawn again for its tracer only while the tracer can still draw its image
// (`pathTracingAccumulating`): a scene that holds nothing to trace through — no file of acceleration
// structures, no tree a mesh brings at run time — draws no traced image at any image, and the view
// rests on its lighting; one whose structures are on their way owes its first traced image.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { pathTracingAccumulating } from './frameState.ts'

/** A path-traced view's runtime, its scene's file of structures read by `file`, none by default. */
const tracedView = (file?: () => Promise<unknown>) =>
  ({
    context: { pathTracing: true, rayTracingFile: file },
    gpu: {},
    layout: { selectionRoots: [] },
  }) as unknown as WebgpuPagesRuntime

test('a path-traced view whose scene holds nothing to trace rests; one whose structures are on their way is drawn again', () => {
  assert.equal(pathTracingAccumulating(tracedView()), false, 'nothing to trace through')
  assert.equal(pathTracingAccumulating(tracedView(async () => ({}))), true, 'its file on its way')
})
