// The scene seen from the camera (`createSceneVisualize`) is encoded at every image the view shows:
// what the image reads, the labels, the draw's rectangle and parameters are kept by the view and
// rewritten in place, the kernel found by a number, each draw's group kept while what it names
// stands — an image whose draws keep their size makes nothing, the triangle trace's door included
// (no scene trace this image: the march draws), measured as the optimiser compiles it, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { sceneViewSession } from './sceneVisualize.fixture.ts'

test("the scene view's encode creates nothing at an image whose draws keep their size", async () => {
  // No cache made: the stand-ins.
  const { device, view, encode, untilDrawn, dispose } = sceneViewSession({
    visualizeHardwareRayTracing: true,
  })
  assert.ok(view.sceneVisualization && view.sceneHardware, 'asked through the triangles')
  try {
    await untilDrawn('drawn by the march, no scene trace this image')
    // The tests' device keeps every write it is given: past the first images, the view's own work
    // alone is measured.
    device.queue.writeBuffer = () => {}
    let labels = 0
    const image = () => void (labels += encode().length)
    const bytes = grown(image, [image]) / SAMPLES
    assert.ok(bytes < 1, `${bytes} bytes an image`)
    assert.equal(labels, 0, 'the scene mode writes no label')
  } finally {
    dispose()
  }
})
