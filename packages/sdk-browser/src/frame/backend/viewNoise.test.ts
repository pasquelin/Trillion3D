// A view's noise turns with its own images: the images another view draws in between move the
// session's count (`run.images`), never the noise of the view that did not draw them. A view drawn
// beside another one every image steps its noise by one, and its sequences (the stochastic slot of
// eight, the blue noise's layers) visit every phase, however many views the page draws.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { drawnQuad } from './drawnQuad.fixture.ts'
import { addWebgpuView, renderWebgpuView } from './state/persistentView.ts'
import { onView } from './state/viewSwitch.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { noiseFrame } from '../render/noiseFrame.ts'
import { STOCHASTIC_SLOTS } from '../../post/taa/frameState.ts'

/** A camera before the quad, moved a little more at each `tick`: every image of it is a change. */
function movingCamera(tick: number) {
  const camera = G.perspectiveCamera(55, 1, 0.1, 100)
  camera.position.set(tick * 0.01, 0, 3)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  return camera
}

// Mutant: the index read off the session's images alone (the other views' images not taken out of
// `noiseFrame`), red — each view steps by two and `noise % 8` takes four values.
test('a view drawn beside another steps its noise by one at each of its images, and meets every phase of the cycle', async () => {
  const { rt } = await drawnQuad()
  const { view: side } = await addWebgpuView(rt, { rect: { x: 4, y: 4, width: 16, height: 8 } })
  const sideNoise: number[] = [],
    mainNoise: number[] = []
  for (let tick = 0; tick < STOCHASTIC_SLOTS + 1; tick++) {
    renderWebgpuView(rt, side, movingCamera(tick), 0)
    sideNoise.push(onView(rt, side, noiseFrame))
    renderWebgpuPages(rt, movingCamera(tick))
    await flushWebgpuPages(rt)
    mainNoise.push(noiseFrame(rt))
  }
  for (const [name, noise] of [
    ['side', sideNoise],
    ['main', mainNoise],
  ] as const) {
    const steps = noise.slice(1).map((value, at) => value - noise[at]!)
    assert.deepEqual(steps, Array(STOCHASTIC_SLOTS).fill(1), `the ${name} view steps by one`)
    const phases = new Set(noise.map((value) => value % STOCHASTIC_SLOTS))
    assert.equal(phases.size, STOCHASTIC_SLOTS, `the ${name} view meets every phase`)
  }
})
