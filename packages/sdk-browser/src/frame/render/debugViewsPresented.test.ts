// The debug views of the `debugViews` row on the screen (#1342): an image that draws one over the display colour composes into it,
// presented once the view is drawn over it (`composesOnCanvas`) — composed onto the canvas alone, the scene seen from the camera
// (`scene-visualization`) ran at every image and the screen kept the composed image, as the reflections' views did before #1598.
import test from 'node:test'
import assert from 'node:assert/strict'
import { presentationOf } from './surfaceLighting.ts'
import { presentedRt } from './presentedRt.fixture.ts'

/** Where an image of the view `diagnostic` is composed, the session's settings `probes`: the canvas, or none (offscreen). */
function target(diagnostic: string, probes: Record<string, unknown> = {}) {
  const canvas = { canvas: true } as unknown as GPUTextureView
  const rt = {
    ...presentedRt(canvas, diagnostic),
    context: probes,
  } as unknown as Parameters<typeof presentationOf>[0]
  return presentationOf(rt, false) === canvas ? 'canvas' : 'offscreen'
}

// Mutant: the row's views left out of the image's target (`debugViewsOverImage`).
test('an image that draws a debug view over the display colour composes offscreen, one that draws none onto the canvas', () => {
  assert.equal(target('beauty'), 'canvas', 'nothing over it')
  assert.equal(target('scene-visualization'), 'offscreen', 'the scene seen from the camera over it')
  assert.equal(target('probe-cache-stats'), 'offscreen', 'a table over it')
  assert.equal(
    target('beauty', { viewProbeGatherVisualizeTraces: true }),
    'offscreen',
    'a view asked by its setting',
  )
})
