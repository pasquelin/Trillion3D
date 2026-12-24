// A still view's cut (`cutRest.ts`), with no GPU: the main view's cut rests where its last readback was cut under the camera and the
// poses in place and its occlusion hid nothing; its planes and render matrix are then the camera's own, widened by a pixel past any
// jitter, the same at every image — so the cut stands (`../../geometry/dag/cutStands.ts`) —, and it hides no cluster a jittered image
// could show.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { engineCamera } from '../../camera/camera.fixture.ts'
import { cameraSelectionUniforms, createSelectionUniforms } from '../../gpu/core/selection.ts'
import { clipWindowMatrix4 } from '../../../../math/src/projection/clip.ts'
import { restCut } from './cutRest.ts'
import { BECAUSE } from '../../diagnostic/why/names.ts'

const SIZE = [640, 360] as const

/** A camera looking down -z from the origin, and a runtime whose main view's readback is `read`. */
function still(
  read: Partial<{
    held: boolean
    occluded: number
    postHidden: number
    aside: boolean
    moving: boolean
    established: boolean
  }> = {},
) {
  const camera = G.perspectiveCamera(60, SIZE[0] / SIZE[1], 0.5, 1000)
  camera.position.set(0, 0, 0)
  camera.lookAt(0, 0, -1)
  camera.updateMatrixWorld(true)
  const cam = engineCamera(camera)
  const main = {}
  const rt = {
    run: {
      selectionUniforms: createSelectionUniforms(),
      gpuSelection: {},
      gpuMetricsReady: true,
      cutPosesHeld: read.held ?? true,
      occluded: read.occluded ?? 0,
      postHidden: read.postHidden ?? 0,
      cullView: undefined,
      // An image the hold would hold still, drawn for a measurement; or, `established`, the image the hold establishes the view on and
      // then holds (`stillImage`).
      imageAsked: {
        verdict: 0,
        because: read.moving || read.established ? BECAUSE.firstImage : BECAUSE.forced,
      },
      stillImage: !!read.established,
    },
    views: { main, active: read.aside ? {} : main },
    gpu: { targetSize: [...SIZE] },
  }
  return { cam, rt: rt as unknown as Parameters<typeof restCut>[0] }
}

/** The uniforms an image writes under the jitter `(jx, jy)` pixels, then rested. */
function restedAt(jx: number, jy: number) {
  const { cam, rt } = still()
  const jittered = clipWindowMatrix4(
    new Float64Array(16),
    cam.viewProjection,
    1,
    1,
    (2 * jx) / SIZE[0],
    (2 * jy) / SIZE[1],
  )
  cameraSelectionUniforms(cam, 1, [...SIZE], rt.run.selectionUniforms, jittered)
  assert.equal(restCut(rt, cam), true)
  return rt.run.selectionUniforms
}

// Mutants: the planes left jittered (`restCut` writing no projection), red on the two phases; no widening (scales of 1), red on the
// corner; a readback whose occlusion hid clusters rested, red.
test('a still view rests: its planes and render matrix the same whatever the jitter, wide enough for any', () => {
  const a = restedAt(0.4, -0.3),
    b = restedAt(-0.45, 0.2)
  assert.deepEqual(Array.from(a.planes), Array.from(b.planes))
  assert.deepEqual(Array.from(a.viewProj), Array.from(b.viewProj))
  // A point half a pixel past the right edge of the view, which a jitter of half a pixel brings in, is inside the planes.
  const depth = 10,
    halfWidth = depth * Math.tan((60 * Math.PI) / 360) * (SIZE[0] / SIZE[1])
  const x = halfWidth * (1 + 1 / SIZE[0])
  const inside = [0, 1, 2, 3].every((k) => {
    const p = a.planes.subarray(4 * k, 4 * k + 4)
    return p[0]! * x + p[2]! * -depth + p[3]! >= 0
  })
  assert.ok(inside, 'the point half a pixel past the edge is kept')
})

test('a view rests only in an image the hold would hold, where its readback holds and hid nothing, the main view following its camera', () => {
  for (const read of [
    { held: false },
    { occluded: 3 },
    { postHidden: 1 },
    { aside: true },
    { moving: true },
  ]) {
    const { cam, rt } = still(read)
    assert.equal(restCut(rt, cam), false, JSON.stringify(read))
  }
})

// Mutant: an image rests only where a measurement forces it (\`stillImage\` not read), red: the view is held on a cut in two passes, and
// the first image a measurement forces cuts again, at rest (#1598).
test('the image the hold establishes the view on rests, so the cut it holds stands for the images after', () => {
  const { cam, rt } = still({ established: true })
  assert.equal(restCut(rt, cam), true)
  // Nor where its readback hid clusters.
  const hid = still({ established: true, occluded: 2 })
  assert.equal(restCut(hid.rt, hid.cam), false)
})
